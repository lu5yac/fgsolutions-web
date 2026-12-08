# FG Control de Obras — publicación desde GitHub

Repositorio: `lu5yac/fgsolutions-web`.

## Qué quedó preparado
- Workflow de GitHub Actions para validar y publicar Google Apps Script.
- Manifiesto `appsscript.json` con zona horaria de Argentina y runtime V8.
- Exclusión de credenciales locales de clasp mediante `.gitignore`.
- El workflow actualiza la implementación web que ya usa el portal FG Solutions; no crea una URL distinta.

## Archivos fuente que debe contener esta carpeta
- `Code.gs`
- `Index.html`
- `appsscript.json`

Los dos archivos de aplicación deben ser las versiones multiempresa revisadas y completas. No se debe ejecutar el despliegue hasta que estén presentes; el workflow omite la publicación mientras falten.

## Configuración única de GitHub
Entrá en Settings → Secrets and variables → Actions → New repository secret y agregá solamente estos dos secretos:

1. `CLASP_SCRIPT_ID`: ID del proyecto Apps Script. Se obtiene en Apps Script → Configuración del proyecto → IDs → ID de secuencia de comandos.
2. `CLASPRC_JSON`: contenido completo de `.clasprc.json`, generado en una computadora confiable después de ejecutar `clasp login`.

La implementación web existente ya está identificada a partir del enlace que utiliza el portal:
`AKfycbzApsbRqI9hXVQYaMNfxwNUnSywCGP64czWSTNz2wMcF9RJYTeaDh7aOlw2jGQGrt8bEw`.
El workflow usa ese ID directamente; no hace falta crear otro secreto.

## Cómo generar CLASPRC_JSON
1. Instalá Node.js.
2. Ejecutá `npm install -g @google/clasp`.
3. Ejecutá `clasp login` y autorizá la cuenta Google propietaria/editora del proyecto.
4. Copiá el contenido del archivo local `.clasprc.json` y guardalo como secreto `CLASPRC_JSON` en GitHub.
5. Nunca subas `.clasprc.json` al repositorio ni lo envíes por chat.

También debe estar habilitada Google Apps Script API en el proyecto Google Cloud asociado.

## Publicación automática
Cuando estén los archivos fuente y los dos secretos, cada push a `main` que modifique `Code.gs`, `Index.html` o `appsscript.json`:
1. valida sintaxis JavaScript y JSON;
2. ejecuta `clasp push`;
3. actualiza la implementación web existente.

Se puede ejecutar manualmente desde Actions → Deploy FG Control de Obras → Run workflow.

## Migración y conservación de datos
La migración inicial debe ejecutarse una sola vez desde el editor Apps Script, con una copia de seguridad previa de la hoja actual. La función privada `initializePlatform_` lee las propiedades temporales `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` y `INITIAL_COMPANY_NAME`, asocia la base histórica existente a la primera empresa y elimina esas propiedades al finalizar correctamente.

No borres ni reinicialices la hoja que contiene Personal, Obras, Asistencia e Historial. Verificá la propiedad `DB_ID` antes de la migración.

## Seguridad
- GitHub Pages es el portal estático; Apps Script ejecuta la aplicación.
- Las operaciones de datos se exponen mediante APIs que requieren token de sesión.
- Cada empresa se vincula a una hoja de cálculo independiente resuelta en el servidor.
- Roles: `SUPERADMIN`, `ADMIN_EMPRESA`, `OPERADOR` y `CONSULTA`.
- No guardar contraseñas, tokens ni archivos de autorización en el repositorio.
