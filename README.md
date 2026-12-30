# Casa al día

App web de presupuesto familiar, pensada para el móvil. Los datos se guardan en una hoja de Google Sheets de tu Drive, usada como base de datos relacional, para poder leerla y editarla también fuera de la app (a mano o con un asistente).

- Sin servidor: el navegador habla directamente con Google. Sin analítica.
- Permiso mínimo (`drive.file`): la app solo alcanza las hojas que crea o que eliges tú.
- Sin datos en el código: cuentas, categorías, fijos y ajustes viven en la hoja.

## Probarla

```sh
npm install
npm run dev     # http://localhost:5173
npm test
npm run build   # deja la web estática en dist/
```

«Probar con datos inventados» funciona sin configurar nada.

## Puesta en marcha

### 1. Publicarla (gratis, con HTTPS)

1. En GitHub: **Settings → Pages → Source: GitHub Actions**.
2. Lleva el código a `main`. El flujo `desplegar.yml` prueba, compila y publica.
3. La dirección será `https://<usuario>.github.io/<repositorio>/`.

También sirve cualquier alojamiento estático: basta con subir `dist/`.

### 2. Preparar el acceso de Google (una vez)

En [console.cloud.google.com](https://console.cloud.google.com):

1. Crea un proyecto.
2. En **APIs y servicios → Biblioteca**, activa **Google Sheets API**, **Google Drive API** y **Google Picker API**.
3. En **Google Auth Platform** (pantalla de consentimiento), tipo de usuarios **Externo**. Añade el permiso `.../auth/drive.file`. En **Público**, añade como usuarios de prueba las cuentas que la vayan a usar.
4. En **Clientes**, crea un **ID de cliente de OAuth** de tipo **Aplicación web**. En **Orígenes autorizados de JavaScript** pon el origen de la app, sin ruta: `https://<usuario>.github.io` (y `http://localhost:5173` para desarrollo).
5. En **Credenciales**, crea una **clave de API**. Restríngela a la **Google Picker API** y al sitio web de la app. Solo hace falta para elegir hojas que ya existan o que te hayan compartido.

Ninguno de los dos valores es secreto. Puedes escribirlos en la app en cada dispositivo o guardarlos como variables del repositorio (**Settings → Secrets and variables → Actions → Variables**): `GOOGLE_CLIENT_ID` y `GOOGLE_API_KEY`.

### 3. Conectar

Abre la app, inicia sesión y pulsa **Crear hoja**. En otro móvil con la misma cuenta aparecerá en la lista. Para otra persona, comparte la hoja con ella en Drive y que la elija con **Elegir en Google Drive**.

Para instalarla, usa «Añadir a pantalla de inicio» del navegador.

## La hoja

Al conectar, la app comprueba que existan estas pestañas y sus columnas, y **añade solo lo que falte**. Nunca borra, renombra ni reordena. Si la hoja ya tenía contenido, antes guarda una copia de seguridad en tu Drive.

`Config` · `Cuentas` · `Categorias` · `Deudas` · `Series` · `Sobres` · `Movimientos` · `PresupuestosMes` · `Cierres` · `Registro`

La pestaña **LEEME** se genera desde el propio esquema y documenta columnas, signos, fórmulas y cómo apuntar un gasto. Es lo que debe leer un asistente antes de escribir. La app tolera filas incompletas: pone el `id`, entiende nombres en lugar de identificadores, y también `✅`/`❗` y `1.202,75 €`. Lo que no entiende aparece en **Más → Revisar datos**.

## Cómo está hecha

```
src/dominio/        Reglas y cálculos. Funciones puras, sin red ni pantalla.
src/datos/
  esquema.ts        Tablas y columnas (única definición).
  repositorio.ts    CONTRATO de almacenamiento.
  almacen.ts        Copia local, cola de cambios, sincronización y conflictos.
  memoria.ts        Implementación en memoria (demostración).
  hojas/            Implementación con Google Sheets.
src/ui/             Interfaz (Preact).
```

### Cambiar la hoja por SQL

El dominio y `almacen.ts` solo conocen la interfaz `Repositorio`, con tres operaciones: `cargar`, `guardar` y `registro`.

1. Escribe una clase que la implemente (por ejemplo, `datos/sql/repositorio.ts` llamando a una API propia). `esquema.ts` ya describe tablas, tipos y claves ajenas.
2. Añádela a la lista de `tests/repositorio.test.ts`: los tests del contrato le aplican tal cual.
3. Créala en `ui/conexion.ts` y añade su pantalla de conexión. La actual (`ConectarHojas`) y el importador, en `ui/sistema.tsx`, son lo único de la interfaz ligado a Google.

SQL sí necesitaría un servidor con su propio inicio de sesión.

### Decisiones

- **Concurrencia.** Antes de guardar se relee la hoja, se busca cada fila por `id` y se compara con lo que se había leído. Si alguien la cambió, no se escribe y se muestran ambas versiones. Entre esa lectura y la escritura queda una ventana de menos de un segundo que la API de Sheets no permite cerrar.
- **Sin conexión.** Se ve lo último leído, con su hora, y los cambios se encolan en el dispositivo hasta poder guardarlos.
- **Sesión.** Google da permisos de una hora. Al caducar, la app sigue funcionando y pide renovar con un toque.
- **Fijos.** Se escriben como movimientos previstos hasta 12 meses vista (`horizonte_meses` en `Config`); más allá se calculan al vuelo.
- **Presupuesto sin gastar.** Cuenta como pendiente en la previsión de su cuenta. Deja de contar al acabar el mes, al cerrarlo o al marcar que no se gastará más.
