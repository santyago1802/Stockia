
/* ============================================================
   STOCKIA - GESTIÓN DE MATERIALES
   Migración: 2026_gestion_materiales.sql
   Base de datos: PostgreSQL / Neon
   Rama de trabajo: STOCKIA_DEFINITIVO

   Agrega información complementaria al catálogo.
   Conserva registros existentes.
   No duplica unidad de medida, fecha de ingreso
   ni punto de reorden.
   Registra el estado físico en herramientas serializadas.

   Ejecutar únicamente en la rama de desarrollo.
   ============================================================ */

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '0';


/* ============================================================
   1. INFORMACIÓN GENERAL DEL MATERIAL
   ============================================================ */

ALTER TABLE public.material
    ADD COLUMN IF NOT EXISTS estado_producto VARCHAR(20)
        NOT NULL DEFAULT 'activo',

    ADD COLUMN IF NOT EXISTS ficha_tecnica TEXT,

    ADD COLUMN IF NOT EXISTS nivel_obsolescencia VARCHAR(20)
        NOT NULL DEFAULT 'vigente',

    ADD COLUMN IF NOT EXISTS stock_maximo NUMERIC(14,3),

    ADD COLUMN IF NOT EXISTS ubicacion_fisica VARCHAR(150),

    ADD COLUMN IF NOT EXISTS pasillo_seccion VARCHAR(100);


/* ============================================================
   2. VALIDAR ESTADO DEL PRODUCTO
   ============================================================ */

ALTER TABLE public.material
    DROP CONSTRAINT IF EXISTS material_estado_producto_check;

ALTER TABLE public.material
    ADD CONSTRAINT material_estado_producto_check
    CHECK (
        estado_producto IN (
            'activo',
            'inactivo',
            'retirado'
        )
    );


/* ============================================================
   3. VALIDAR NIVEL DE OBSOLESCENCIA
   ============================================================ */

ALTER TABLE public.material
    DROP CONSTRAINT IF EXISTS material_nivel_obsolescencia_check;

ALTER TABLE public.material
    ADD CONSTRAINT material_nivel_obsolescencia_check
    CHECK (
        nivel_obsolescencia IN (
            'vigente',
            'bajo',
            'medio',
            'alto',
            'obsoleto'
        )
    );


/* ============================================================
   4. VALIDAR STOCK MÁXIMO

   Es opcional.
   Cuando se registra, no puede ser negativo.

   El punto de reorden continúa en:
   detalle_proveedor.stock_minimo

   La comparación entre stock máximo y mínimo se validará
   desde el backend, porque pertenecen a tablas diferentes.
   ============================================================ */

ALTER TABLE public.material
    DROP CONSTRAINT IF EXISTS material_stock_maximo_check;

ALTER TABLE public.material
    ADD CONSTRAINT material_stock_maximo_check
    CHECK (
        stock_maximo IS NULL
        OR stock_maximo >= 0
    );


/* ============================================================
   5. ESTADO FÍSICO DE HERRAMIENTAS SERIALIZADAS

   serie_material.estado:
   estado operativo (disponible, prestado, mantenimiento, baja).

   serie_material.estado_fisico:
   condición física real de la herramienta.
   ============================================================ */

ALTER TABLE public.serie_material
    ADD COLUMN IF NOT EXISTS estado_fisico VARCHAR(20)
        NOT NULL DEFAULT 'bueno';

ALTER TABLE public.serie_material
    DROP CONSTRAINT IF EXISTS serie_material_estado_fisico_check;

ALTER TABLE public.serie_material
    ADD CONSTRAINT serie_material_estado_fisico_check
    CHECK (
        estado_fisico IN (
            'bueno',
            'regular',
            'danado',
            'inservible'
        )
    );


/* ============================================================
   6. ÍNDICES PARA CONSULTAS
   ============================================================ */

CREATE INDEX IF NOT EXISTS idx_material_estado_producto
    ON public.material (estado_producto);

CREATE INDEX IF NOT EXISTS idx_material_obsolescencia
    ON public.material (nivel_obsolescencia);

CREATE INDEX IF NOT EXISTS idx_material_ubicacion
    ON public.material (ubicacion_fisica);

CREATE INDEX IF NOT EXISTS idx_serie_estado_fisico
    ON public.serie_material (estado_fisico);


/* ============================================================
   7. VALIDACIÓN FINAL
   ============================================================ */

DO $$
BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'material'
          AND column_name = 'estado_producto'
    ) THEN
        RAISE EXCEPTION
            'No se creó material.estado_producto';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'material'
          AND column_name = 'stock_maximo'
    ) THEN
        RAISE EXCEPTION
            'No se creó material.stock_maximo';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'serie_material'
          AND column_name = 'estado_fisico'
    ) THEN
        RAISE EXCEPTION
            'No se creó serie_material.estado_fisico';
    END IF;

END $$;

COMMIT;
