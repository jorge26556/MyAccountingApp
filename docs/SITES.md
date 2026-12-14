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
