# Copias de seguridad

Todos los días a las 3:00 a. m. (hora de Colombia), GitHub Actions saca una copia de Supabase (workflow `.github/workflows/respaldo.yml`). La copia incluye:

- **Base de datos:** el esquema `public` completo, con tablas, datos, funciones, reglas RLS y políticas.
- **Cuentas de acceso:** `auth.users` y `auth.identities`.
- **Lista de buckets:** `storage.buckets`.
- **Archivos:** todos los de Storage, es decir documentos y fotos.

La copia se cifra con AES-256 y se guarda **30 días** como artefacto del workflow. El repositorio es público, así que cualquier persona puede descargar el archivo, pero sin la frase de cifrado no se puede abrir.

## Configuración (una sola vez)

En GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Hay que crear cuatro secretos:

| Secreto | De dónde sale |
|---|---|
| `SUPABASE_DB_URL` | En Supabase: **Connect → Connection string → Session pooler**. Copia la URI **tal cual**, dejando `[YOUR-PASSWORD]` como está. |
| `SUPABASE_DB_PASSWORD` | La contraseña de la base de datos, que puede tener símbolos. Si no la recuerdas, cámbiala en **Project Settings → Database → Reset database password**. La aplicación no la usa, así que cambiarla no la afecta. |
| `SUPABASE_SERVICE_ROLE_KEY` | La misma clave `service_role` que está en Vercel (**Project Settings → API Keys**). |
| `BACKUP_PASSPHRASE` | Una frase larga que inventes, de 20 caracteres o más. **Guárdala fuera de GitHub**, por ejemplo en un gestor de contraseñas: sin ella las copias no sirven, y si se pierde no se puede recuperar. |

Para probarlo: **Actions → Respaldo → Run workflow**. Al terminar, la copia aparece en la ejecución, en **Artifacts**.

> GitHub desactiva los workflows programados de un repositorio público si pasan 60 días sin actividad (sin commits) y avisa por correo. Si llega ese aviso, actívalo de nuevo en **Actions → Respaldo → Enable workflow**.
> Si una copia falla, GitHub envía un correo a quien hizo el último cambio en el workflow.

## Descargar y abrir una copia

1. **Actions → Respaldo**, elegir la ejecución y descargar el artefacto. GitHub lo entrega en un `.zip` que contiene `respaldo-AAAA-MM-DD.tar.gz.gpg`.
2. Descifrar y descomprimir. En Windows, `gpg` viene con [Gpg4win](https://gpg4win.org) o con Git Bash:

   ```bash
   gpg --decrypt respaldo-AAAA-MM-DD.tar.gz.gpg > respaldo.tar.gz   # pide la frase
   tar -xzf respaldo.tar.gz
   ```

   Queda una carpeta `respaldo/` con:
   - `db/public.dump`
   - `db/sistema.dump`, que contiene cuentas y buckets
   - `storage/<bucket>/...`, con los archivos

Trata esa carpeta como información confidencial: tiene datos personales de los trabajadores. Bórrala cuando termines.

## Restaurar en un proyecto nuevo de Supabase

Necesitas `pg_restore` versión 17 (viene con PostgreSQL 17) y Node.js. Crea el proyecto nuevo y usa su cadena **Session pooler** como `URL` en los comandos.

```bash
# 1. Cuentas de acceso y buckets (primero, porque perfiles depende de auth.users)
pg_restore --data-only --no-owner --dbname "$URL" respaldo/db/sistema.dump

# 2. Esquema public: tablas, datos, funciones, RLS
pg_restore --no-owner --dbname "$URL" respaldo/db/public.dump

# 3. Archivos de Storage
SUPABASE_URL=https://<proyecto-nuevo>.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=<service_role del proyecto nuevo> \
node scripts/restaurar-storage.mjs respaldo/storage
```

4. En el **SQL Editor** del proyecto nuevo, correr `scripts/restaurar-politicas-storage.sql`, que trae las reglas de acceso a los archivos.
5. En Vercel, cambiar `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` por los del proyecto nuevo, y volver a desplegar.
6. En Supabase, **Authentication → URL Configuration**: poner la URL del sitio.

`pg_restore` puede avisar de objetos que ya existen, como extensiones o el esquema `public`. Esos avisos son normales. Lo importante es que al final estén los datos: revisa el número de filas de algunas tablas, como `trabajadores`, `maquinaria` y `facturas`.

### Restaurar solo una tabla (por ejemplo, tras borrar datos por error)

```bash
pg_restore --list respaldo/db/public.dump | grep "TABLE DATA"               # ver qué hay
pg_restore --data-only --table=maquinaria --file=maquinaria.sql respaldo/db/public.dump
```

Revisa `maquinaria.sql` y aplica solo las filas que falten. No lo corras completo sobre la base en producción, porque duplicaría o chocaría con los datos que ya existen.
