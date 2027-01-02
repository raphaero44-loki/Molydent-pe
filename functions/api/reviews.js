const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
export async function onRequestGet({env}){
  try{
    const results=await env.REVIEWS_DB.batch([
      env.REVIEWS_DB.prepare("SELECT alias,stars,message,created_at FROM reviews WHERE status='approved' ORDER BY created_at DESC LIMIT 30"),
      env.REVIEWS_DB.prepare("SELECT stars,COUNT(*) AS total FROM reviews WHERE status='approved' GROUP BY stars")
    ]);
    let count=0,sum=0;const distribution={1:0,2:0,3:0,4:0,5:0};
    for(const row of results[1].results){const n=Number(row.total);distribution[row.stars]=n;count+=n;sum+=row.stars*n;}
    return response({reviews:results[0].results,count,average:count?sum/count:0,distribution});
  }catch(e){return response({error:'Opiniones no disponibles por el momento.'},503);}
}
export async function onRequestPost({request,env}){
  if(request.headers.get('Origin')!=='https://molydent.pages.dev'||new URL(request.url).hostname!=='molydent.pages.dev')return response({error:'Origen no permitido.'},403);
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return response({error:'Formato no válido.'},415);
  let d;try{if(Number(request.headers.get('Content-Length')||0)>4096)return response({error:'Mensaje demasiado largo.'},413);const raw=await request.text();if(raw.length>4096)return response({error:'Mensaje demasiado largo.'},413);d=JSON.parse(raw);}catch(e){return response({error:'Solicitud no válida.'},400);}
  if(!d||typeof d.alias!=='string'||typeof d.message!=='string'||d.consent!==true||d.website||!Number.isInteger(d.stars)||d.stars<1||d.stars>5)return response({error:'Revisa la puntuación y el consentimiento.'},400);
  const alias=d.alias.trim()||'Visitante',message=d.message.trim();
  if(alias.length>40||message.length<10||message.length>500||/https?:\/\/|www\.|\b[^\s@]+@[^\s@]+\.[^\s@]+\b|(?:\d[\s().-]*){8,}/i.test(alias+' '+message))return response({error:'Usa un alias y un comentario de 10 a 500 caracteres, sin enlaces, teléfonos, correos ni documentos.'},400);
  try{
    const db=env.REVIEWS_DB;
    const dup=await db.prepare("SELECT id FROM reviews WHERE alias=? AND message=? AND stars=? LIMIT 1").bind(alias,message,d.stars).first();
    if(dup)return response({error:'Ya recibimos una opinión idéntica.'},409);
    const recent=await db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE created_at >= strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 hour')").first();
    if(Number(recent.n)>=120)return response({error:'Demasiadas solicitudes, intenta más tarde.'},429);
    await db.prepare("INSERT INTO reviews (id,alias,stars,message,status) VALUES (?,?,?,?, 'pending')").bind(crypto.randomUUID(),alias,d.stars,message).run();
    return response({status:'pending'},201);
  }catch(e){return response({error:'No se pudo guardar la opinión. Intenta más tarde.'},503);}
}