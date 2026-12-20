import { defineTable, defineSchema } from 'convex/server'
import { v } from 'convex/values'
export const subscription = v.object({endpoint:v.string(), keys:v.object({auth:v.string(), p256dh:v.string()})})
export const job = v.object({token:v.string(), at:v.number()})
export default defineSchema({
 devices:defineTable({key:v.string(), subscription, revision:v.number(), lastTest:v.optional(v.number())}).index('by_key',['key']),
 reminders:defineTable({device:v.id('devices'),token:v.string(),at:v.number(),attempt:v.number(),timer:v.optional(v.id('_scheduled_functions')),status:v.string()}).index('by_device',['device'])
})
