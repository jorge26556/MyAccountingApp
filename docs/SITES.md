# Compatibilidad con ChatGPT Sites

**Decisión para la beta**. Conservar Vercel y Supabase para la aplicación completa. Publicar únicamente el [plan de pruebas privado](https://myaccounting-v2-lab-26556.rurallabel256.chatgpt.site) en Sites. La publicación estática fue confirmada como activa con acceso del propietario. Se construyó desde la misma rama, antes de separar adaptadores OCR y funciones de cálculo. La demo no incluye el cliente Supabase ni tiene persistencia financiera. No se dieron de alta dominios, bases, buckets ni automatizaciones.

| Área | Evaluación | Alternativa y validación previa |
|---|---|---|
| Hosting | Vite genera index.html y recursos estáticos. La prueba usa MemoryRouter. La app real usa BrowserRouter, cabeceras y reescrituras de vercel.json que requieren configuración equivalente. | Ensayar rutas directas, PWA, MIME de WebAssembly, caché, cabeceras, actualización de versión y recuperación de contraseña antes de mover el frontend. Usar Worker para rutas si hace falta. |
| PostgreSQL | D1 usa semántica SQLite. Las políticas RLS, auth.uid(), funciones PL/pgSQL, triggers y RPC actuales no se pueden copiar directamente. | Conservar Supabase y probar conectividad desde un entorno separado. Una migración nativa requeriría un Worker que valide identidad y propietario en cada operación, transacciones equivalentes y reconciliación de saldos. |
| Identidad | El acceso privado de Sites y Sign in with ChatGPT no equivalen a una sesión Supabase aprobada. | Conservar Auth y su aprobación. Validar redirecciones separadas. Para sustituirlo, definir correspondencia de identidades y probar revocación antes de abrir datos. |
| Recibos | El bucket privado actual usa carpetas por usuario y enlaces firmados. R2 permite almacenar objetos, pero no hereda esas políticas. | Conservar Storage. Si se usa R2, validar acceso servidor por objeto, MIME, tamaño, caducidad y borrado. OCR local puede operar independientemente. |
| Automatización | Sites permite tareas vinculadas. Hoy la generación ocurre al abrir la aplicación y la RPC usa el contexto autenticado. | Conservar la ejecución actual. Un proceso programado necesita autorización específica sin sesión interactiva, zona local, idempotencia y registro de reintentos. |
| Costes | El prototipo no integra API comercial de OCR, IA, tasas ni agregadores bancarios. | Comprobar cuotas de alojamiento, almacenamiento y transferencia antes de cualquier migración. |

La prueba confirma alojamiento de la demo. No acredita el funcionamiento de Supabase desde el dominio de Sites. [Información de OpenAI sobre inicio de sesión](https://help.openai.com/en/articles/20001410-sign-in-with-chatgpt).

## Segunda publicación de prueba

Esta versión sustituye el arranque limitado a Plan por la interfaz completa de App.tsx con navegación en memoria. La primera publicación sigue siendo reproducible con build:demo. Para esta revisión ejecutar `npm ci` y `npm run build:sites`. El comando imprime la carpeta estática que se debe publicar. Incluye un arranque sin módulos externos y una segunda ruta de carga con recursos locales para políticas que bloquean scripts en línea.

El menú abre Inicio, Movimientos, Plan financiero, Listas de compras, Deudas y préstamos y Configuración. En móvil los accesos para crear un movimiento o abrir el plan se encuentran bajo el saldo. La opción Reiniciar prueba descarta los cambios.

El adaptador scripts/sites-data.mjs sustituye el cliente de Supabase solo durante esta compilación. No autentica usuarios, no implementa permisos o restricciones SQL y no sincroniza información. Los adjuntos privados, perfil real y restauración de copias solo están disponibles en la aplicación conectada. El acceso de Sites se mantiene privado. Utilizar datos ficticios y descargas de prueba. La compilación normal sigue usando Supabase.

En la vista previa se comprobó el menú en pantalla estrecha y se registró un gasto de 12 000 COP. El saldo disminuyó de 5 893 000 a 5 881 000. No se probó una sesión autenticada en un iPhone físico.
