# Resultados de la beta

14 de diciembre de 2026. Datos sintéticos. No se usaron cuentas bancarias, secretos, servicios financieros ni registros reales.

| Comprobación | Resultado observado |
|---|---|
| Base 1c5b61c | npm ci y npm run check correctos. 217 pruebas en 11 archivos. |
| Beta | npm run check correcto. ESLint, 231 pruebas en 12 archivos, TypeScript y Vite. 217 existentes y 14 nuevas. |
| Dependencias | npm audit final sin vulnerabilidades reportadas. El resultado depende de la fecha y del registro. |
| SQL | npm run test:db correcto. PostgreSQL embebido PGlite en memoria con esquemas mínimos simulados para auth y storage. Instalación de schema y 002 a 012. |
| Integración y seguridad | Restaurar un registro, repetir sin duplicarlo, rechazar cambio posterior, impedir borrar historial, aislar dos usuarios, impedir vínculo a cuenta ajena y denegar usuario desaprobado. Un fallo de FK lógica revierte la generación mensual. Febrero registra una sola vez el día 31 ajustado. |
| Navegador | Durante el desarrollo, Chromium con Auth y REST simulados cargó inicio, movimientos, lista, deudas, configuración y plan. Con 501 gastos de 1 y saldo inicial 1000 consultó offsets 0 y 500 y mostró 499. Se abrió el modal de movimiento. |
| Demo | Cinco secciones sin desbordamiento horizontal a 375, 412, 768 y 1440 px después del ajuste de archivos. Se probó cambio de tema, descarga del flujo, importación de una fila y OCR de imagen sintética con TOTAL 25000. Se revisó la vista previa compilada y la publicación privada terminó con éxito. |

Los ensayos de navegador fueron puntuales sobre versiones intermedias. El último refactor de servicios y cálculos pasó la suite automatizada. PGlite no verifica el servidor HTTP de PostgREST, entrega de correo, tokens reales ni políticas efectivas de un bucket remoto. No se certificaron todos los flujos de escritura, accesibilidad integral, rendimiento a escala, dispositivos físicos ni recuperación ante desastre. La revisión de código y dependencias no es una auditoría externa de seguridad.
