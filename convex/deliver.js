"use node"
import { internalAction } from './_generated/server'
import { internal } from './_generated/api'
import { v } from 'convex/values'
import * as webpush from 'web-push'

export const send=internalAction({
 args:{id:v.id('reminders'),attempt:v.number()},returns:v.null(),
 handler:async(ctx,args)=>{
  const current=await ctx.runQuery(internal.push.current,args)
  if(!current)return null
  const {sub,token,at}=current
  const TTL=Math.floor((at+300000-Date.now())/1000)
  if(TTL<1)return null
  let code=0
  try {
   const response=await webpush.sendNotification(sub,JSON.stringify({token}),{
    TTL,timeout:10000,urgency:'high',topic:token.slice(0,32),
    vapidDetails:{subject:process.env.CONVEX_SITE_URL,publicKey:process.env.VAPID_PUBLIC.trim(),privateKey:process.env.VAPID_PRIVATE.trim()}
   })
   code=response.statusCode
  } catch(error){ code=error.statusCode||0 }
  await ctx.runMutation(internal.push.result,{...args,code})
  return null
 }
})
