// Crea gli accessi e cambia le password. Lo può fare solo un gestore (o chiunque, una volta sola, per il primo gestore).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const secret = () => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  return (keys && JSON.parse(keys)['default']) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
}
const reply = (body: unknown) => Response.json(body, { headers: cors })
const slug = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, secret(), { auth: { persistSession: false, autoRefreshToken: false } })
    const { azione, id, nome, password, ruolo } = await req.json()
    if (typeof password !== 'string' || password.length < 6) return reply({ errore: 'La password deve avere almeno 6 caratteri.' })

    const { count, error: e0 } = await db.from('profili').select('id', { count: 'exact', head: true })
    if (e0) throw e0
    const primo = azione === 'primo'
    if (primo && count) return reply({ errore: 'Il primo accesso esiste già. Entra con nome e password.' })
    if (!primo) {
      const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
      const { data } = await db.auth.getUser(token)
      const { data: io } = data.user ? await db.from('profili').select('ruolo, attivo').eq('id', data.user.id).maybeSingle() : { data: null }
      if (!io?.attivo || io.ruolo !== 'gestore') return reply({ errore: 'Questa operazione la può fare solo un gestore.' })
    }

    if (azione === 'password') {
      const { data: p } = await db.from('profili').select('id').eq('id', id).maybeSingle()
      if (!p) return reply({ errore: 'Accesso non trovato.' })
      const { error } = await db.auth.admin.updateUserById(id, { password })
      if (error) throw error
      return reply({ ok: true })
    }
    if (!primo && azione !== 'crea') return reply({ errore: 'Azione non valida.' })

    const n = String(nome ?? '').trim().slice(0, 24), utente = slug(n)
    if (!utente) return reply({ errore: 'Scrivi il nome.' })
    const { data: gia } = await db.from('profili').select('id').eq('utente', utente).maybeSingle()
    if (gia) return reply({ errore: 'Questo nome esiste già.' })
    const { data, error } = await db.auth.admin.createUser({ email: utente + '@barrocco.local', password, email_confirm: true })
    if (error) throw error
    const { error: e2 } = await db.from('profili').insert({ id: data.user.id, nome: n, utente, ruolo: primo || ruolo === 'gestore' ? 'gestore' : 'dipendente' })
    if (e2) { await db.auth.admin.deleteUser(data.user.id); throw e2 }
    return reply({ ok: true, utente })
  } catch (e) {
    console.error(e)
    return reply({ errore: 'Non riuscito. Riprova tra poco.' })
  }
})
