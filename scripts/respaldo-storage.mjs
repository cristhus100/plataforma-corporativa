// Descarga todos los archivos de Supabase Storage (documentos y fotos) a una
// carpeta local, conservando bucket/ruta. Lo usa el workflow de respaldo
// (.github/workflows/respaldo.yml); también se puede correr a mano:
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/respaldo-storage.mjs <carpeta>
//
// No imprime nombres de archivo: el repositorio es público y los registros de
// GitHub Actions también.
import { createClient } from '@supabase/supabase-js'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const url = process.env.SUPABASE_URL
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
const destino = process.argv[2]

if (!url || !clave || !destino) {
  console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o la carpeta de destino.')
  process.exit(1)
}

const supabase = createClient(url, clave, { auth: { persistSession: false } })

// Lista recursivamente un bucket (las carpetas vienen con id null)
async function listarTodo(bucket, prefijo = '') {
  const archivos = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(prefijo, { limit: 1000, offset })
    if (error) throw new Error(`No se pudo listar ${bucket}: ${error.message}`)
    for (const item of data) {
      const ruta = prefijo ? `${prefijo}/${item.name}` : item.name
      if (item.id === null) archivos.push(...await listarTodo(bucket, ruta))
      else archivos.push(ruta)
    }
    if (data.length < 1000) break
  }
  return archivos
}

const { data: buckets, error } = await supabase.storage.listBuckets()
if (error) {
  console.error(`No se pudieron listar los buckets: ${error.message}`)
  process.exit(1)
}

// Descarga con la librería y, si falla, directo a la API con cada parte de la
// ruta codificada (la librería no encuentra nombres con espacios al final,
// p. ej. una foto antigua llamada "962H ").
async function descargar(bucket, ruta) {
  const { data, error: err } = await supabase.storage.from(bucket).download(ruta)
  if (!err) return Buffer.from(await data.arrayBuffer())
  const rutaCodificada = ruta.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(`${url}/storage/v1/object/authenticated/${bucket}/${rutaCodificada}`, {
    headers: { Authorization: `Bearer ${clave}`, apikey: clave },
  })
  if (!res.ok) return null
  return Buffer.from(await res.arrayBuffer())
}

let total = 0
let fallidos = 0
for (const { name: bucket } of buckets) {
  const rutas = await listarTodo(bucket)
  for (const ruta of rutas) {
    const contenido = await descargar(bucket, ruta)
    if (!contenido) { fallidos++; continue }
    const archivo = path.join(destino, bucket, ...ruta.split('/'))
    // Defensa: ninguna ruta puede salir de la carpeta de destino
    if (!path.resolve(archivo).startsWith(path.resolve(destino) + path.sep)) { fallidos++; continue }
    await mkdir(path.dirname(archivo), { recursive: true })
    await writeFile(archivo, contenido)
    total++
  }
  console.log(`${bucket}: ${rutas.length} archivo(s)`)
}

console.log(`Descargados: ${total}. Fallidos: ${fallidos}.`)
if (fallidos > 0) process.exit(1)
