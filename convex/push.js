import { mutation, internalMutation, internalQuery } from './_generated/server'
import { internal } from './_generated/api'
import { v,ConvexError } from 'convex/values'
import { subscription, job } from './schema'

const id=v.id('reminders')
const valid=s=>/^[0-9a-f]{64}$/.test(s)
async function find(ctx,secret) {
 if(!valid(secret)) throw new ConvexError('Invalid device')
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))
 const key=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
 const device=await ctx.db.query('devices').withIndex('by_key',q=>q.eq('key',key)).unique()
 return {key,device}
}
async function clear(ctx,device) {
 const rows=await ctx.db.query('reminders').withIndex('by_device',q=>q.eq('device',device)).take(128)
 for(const row of rows){
  if(row.timer) await ctx.scheduler.cancel(row.timer)
  await ctx.db.delete(row._id)
 }
}
async function schedule(ctx,device,{token,at}){
 if(!valid(token)||!Number.isSafeInteger(at)||at>Date.now()+366*86400000)throw new ConvexError('Invalid schedule')
 if(at<Date.now()-30000)return
 const key=await ctx.db.insert('reminders',{device,token,at,status:'queued',attempt:0})
 const timer=await ctx.scheduler.runAt(at,internal.push.attempt,{id:key})
 await ctx.db.patch(key,{timer})
}
export const replace=mutation({
 args:{secret:v.string(),revision:v.number(),sub:v.union(subscription,v.null()),jobs:v.array(job)},returns:v.null(),
 handler:async(ctx,{secret,revision,sub,jobs})=>{
  if(!Number.isSafeInteger(revision)||jobs.length>100)throw new ConvexError('Invalid schedule')
  const {key,device}=await find(ctx,secret)
  if(device && device.revision>=revision)return null
  if(device)await clear(ctx,device._id)
  if(!sub){
   if(device)await ctx.db.delete(device._id)
   return null
  }
  const url=new URL(sub.endpoint)
  const allowed=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(url.hostname)||url.hostname.endsWith('.notify.windows.com')
  if(!allowed||url.protocol!=='https:'||url.port||url.username||url.password||sub.endpoint.length>4096||!/^[-_\w]{22}$/.test(sub.keys.auth)||!/^[-_\w]{87}$/.test(sub.keys.p256dh))throw new ConvexError('Unsupported push provider')
  const values={key,revision,subscription:sub}
  const did=device?device._id:await ctx.db.insert('devices',values)
  if(device)await ctx.db.patch(did,values)
  for(const next of jobs)await schedule(ctx,did,next)
  return null
 }
})
export const attempt=internalMutation({
 args:{id},returns:v.null(),handler:async(ctx,{id})=>{
  const row=await ctx.db.get(id)
  if(!row||row.status==='accepted')return null
  if(row.at+300000<Date.now()||row.attempt>=3){
   await ctx.db.patch(id,{status:'expired',timer:undefined})
   return null
  }
  const attempt=row.attempt+1
  // A watchdog covers actions that terminate before reporting a result.
  const timer=await ctx.scheduler.runAfter(attempt*30000,internal.push.attempt,{id})
  await ctx.db.patch(id,{attempt,timer,status:'sending'})
  await ctx.scheduler.runAfter(0,internal.deliver.send,{id,attempt})
  return null
 }
})
export const current=internalQuery({
 args:{id,attempt:v.number()},returns:v.union(v.null(),v.object({sub:subscription,token:v.string(),at:v.number()})),
 handler:async(ctx,{id,attempt})=>{
  const row=await ctx.db.get(id)
  if(!row||row.attempt!==attempt||row.status!=='sending')return null
  const d=await ctx.db.get(row.device)
  return d?{sub:d.subscription,token:row.token,at:row.at}:null
 }
})
export const result=internalMutation({
 args:{id,attempt:v.number(),code:v.number()},returns:v.null(),handler:async(ctx,{id,attempt,code})=>{
  const row=await ctx.db.get(id)
  if(!row||row.attempt!==attempt)return null
  if(code===410||code===404){
   await clear(ctx,row.device)
   await ctx.db.delete(row.device)
  }else if(code>=200 && code<300){
   if(row.timer)await ctx.scheduler.cancel(row.timer)
   await ctx.db.patch(id,{status:'accepted',timer:undefined})
  }
  return null
 }
})
