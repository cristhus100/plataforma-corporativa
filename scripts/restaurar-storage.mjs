// Vuelve a subir a Supabase Storage los archivos de una copia de seguridad
// (la carpeta "storage" que sale al descifrar el respaldo). Ver docs/RESPALDOS.md.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/restaurar-storage.mjs respaldo/storage
//
// Cada subcarpeta es un bucket. Si el bucket no existe se crea privado, salvo
// fotos-maquinaria, que la aplicación usa como público. No borra nada: los
// archivos que ya existan se reemplazan.
import { createClient } from '@supabase/supabase-js'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const url = process.env.SUPABASE_URL
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
const origen = process.argv[2]

if (!url || !clave || !origen) {
  console.error('Faltan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o la carpeta de origen.')
  process.exit(1)
}

const BUCKETS_PUBLICOS = new Set(['fotos-maquinaria'])
const supabase = createClient(url, clave, { auth: { persistSession: false } })

async function archivosDe(carpeta) {
  const out = []
  for (const e of await readdir(carpeta, { withFileTypes: true })) {
    const ruta = path.join(carpeta, e.name)
    if (e.isDirectory()) out.push(...await archivosDe(ruta))
    else out.push(ruta)
  }
  return out
}

const { data: existentes } = await supabase.storage.listBuckets()
const nombresExistentes = new Set((existentes || []).map((b) => b.name))

let subidos = 0
let fallidos = 0
for (const e of await readdir(origen, { withFileTypes: true })) {
  if (!e.isDirectory()) continue
  const bucket = e.name
  if (!nombresExistentes.has(bucket)) {
    const { error } = await supabase.storage.createBucket(bucket, { public: BUCKETS_PUBLICOS.has(bucket) })
    if (error) { console.error(`No se pudo crear el bucket ${bucket}: ${error.message}`); fallidos++; continue }
  }
  const base = path.join(origen, bucket)
  for (const archivo of await archivosDe(base)) {
    const ruta = path.relative(base, archivo).split(path.sep).join('/')
    const { error } = await supabase.storage.from(bucket).upload(ruta, await readFile(archivo), { upsert: true })
    if (error) { console.error(`Falló ${bucket}/${ruta}: ${error.message}`); fallidos++ } else subidos++
  }
  console.log(`${bucket}: listo`)
}

console.log(`Subidos: ${subidos}. Fallidos: ${fallidos}.`)
if (fallidos > 0) process.exit(1)
