import {z} from 'zod'
import {login} from './auth.js'

export const id=z.string().regex(/^[a-f\d]{24}$/i)
const text=z.string().trim().min(2).max(100)
const tags=z.array(z.string().trim().min(1).max(80)).max(30).transform(v=>[...new Set(v)])
const description=z.string().trim().max(1500).optional()
const account={name:text,email:login.shape.email,isActive:z.boolean()}
export const forms={
  customers:z.strictObject({...account,companyId:id}),
  agents:z.strictObject({...account,availability:z.enum(['Available','Busy','Unavailable','Away']).optional(),departmentId:id.nullable(),skills:tags,onLeave:z.boolean().optional(),workloadLimit:z.number().int().min(1).max(500).optional()}),
  companies:z.strictObject({
    companyName:text.max(150),contactEmail:account.email,
    phone:z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/).refine(v=>v.replace(/\D/g,'').length>=7,'Use at least seven digits'),
    address:z.string().trim().max(300).optional(),isActive:z.boolean()
  }),
  departments:z.strictObject({name:text,description,categories:tags,issueTypes:tags.optional(),isActive:z.boolean().optional()}),
  projects:z.strictObject({projectName:text,companyId:id,description,status:z.enum(['Active','On hold','Completed'])})
}
export const filters=z.strictObject({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(10),
  search:z.string().trim().max(100).default(''),
  companyId:id.optional(),departmentId:id.optional(),
  active:z.enum(['true','false']).optional(),
  approvalStatus:z.enum(['PENDING','APPROVED','REJECTED','SUSPENDED']).optional()
})
