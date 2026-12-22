import { z } from 'zod'
export const login = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(1,'Enter a password').max(72).refine(s => Buffer.byteLength(s) <= 72, 'Maximum 72 bytes')
}).strict()
export const register = login.extend({
  name: z.string().trim().min(2).max(100),
  designation:z.string().trim().max(100).optional().default(''),
  companyName: z.string().trim().min(2).max(150),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/).refine(s => s.replace(/\D/g,'').length >= 7, 'Enter a valid phone number').optional().default(''),
  companyEmail:z.union([z.literal(''),z.string().trim().email().max(254)]).optional().default(''),
  companyWebsite:z.union([z.literal(''),z.url().max(500)]).optional().default(''),
  industry:z.string().trim().max(100).optional().default(''),
  companySize:z.string().trim().max(50).optional().default(''),
  companyAddress:z.string().trim().max(300).optional().default(''),
  confirmPassword: z.string().max(72)
}).refine(v => v.password === v.confirmPassword, { path:['confirmPassword'], message:'Passwords must match' })

export const google=z.strictObject({
  credential:z.string().min(20).max(6000),
  mode:z.enum(['login','register']).default('login'),
  companyName:z.string().trim().min(2).max(150).optional()
}).refine(value=>value.mode!=='register'||Boolean(value.companyName),{
  path:['companyName'],message:'Enter your company name to request access.'
})
