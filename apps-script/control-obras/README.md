# FG Control de Obras — código fuente en GitHub

Este directorio será la fuente oficial del proyecto Google Apps Script. Los archivos `Code.gs`, `Index.html` y `appsscript.json` se publicarán desde aquí mediante GitHub Actions y `clasp`.

## Estado
- Repositorio conectado: `lu5yac/fgsolutions-web`.
- La automatización de publicación queda preparada.
- No se publica nada en Google hasta configurar los secretos de GitHub.
- La base de datos actual de Google Sheets no se modifica desde GitHub.

## Configuración única requerida en GitHub
En Settings → Secrets and variables → Actions → New repository secret, crear:

1. `CLASP_SCRIPT_ID`: Script ID del proyecto Apps Script actual (Configuración del proyecto → IDs).
2. `CLASP_DEPLOYMENT_ID`: ID de la implementación web existente que se desea actualizar. No usar la URL /exec.
3. `CLASPRC_JSON`: contenido completo del archivo local `.clasprc.json` generado por `clasp login`. Nunca subirlo al repositorio.

La cuenta Google usada para generar `.clasprc.json` debe tener acceso de edición al proyecto Apps Script. Activar la API de Google Apps Script en el proyecto Google Cloud asociado.

## Publicación
Una vez agregados los archivos fuente y configurados los tres secretos, cada push a `main` que modifique `Code.gs` o `Index.html` ejecutará:
- instalación de clasp;
- autenticación usando el secreto;
- `clasp push --force`;
- actualización de la implementación web indicada.

El workflow no crea una implementación nueva ni cambia la URL pública: actualiza el deployment ID configurado.

## Primera migración multiempresa
No ejecutar la inicialización de la plataforma hasta:
- tener una copia de seguridad de la hoja actual;
- confirmar que el Script ID apunta al proyecto correcto;
- revisar que la propiedad de script `DB_ID` siga apuntando a la hoja histórica correcta.

La inicialización multiempresa debe ejecutarse una sola vez desde el editor de Apps Script. Nunca guardar contraseñas ni tokens en GitHub, archivos del repositorio o código fuente.

## Importante
GitHub Pages aloja el portal estático; Google Apps Script ejecuta la aplicación y accede a Sheets. GitHub no sustituye la autenticación ni la seguridad del backend.
