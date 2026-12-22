import {z} from 'zod'
import {id} from './directory.js'

export const categories=['Semiconductor and IC Design','PCB Design and Hardware','Embedded Engineering','Simulation and Analysis','Automation and IoT','Software and Integration','Other Technical Support']
export const statuses=['OPEN','ASSIGNED','IN_PROGRESS','WAITING_FOR_CUSTOMER','RESOLVED','CLOSED','REOPENED','CANCELLED']
export const priorities=['Critical','High','Medium','Low']
const text=max=>z.string().trim().min(1).max(max)
const priority=z.enum(priorities)
const status=z.enum(statuses)
const category=text(80)
const target={departmentId:id.optional(),override:z.boolean().optional()}
const version=z.number().int().nonnegative()
const reason=text(500)
const issue={subject:text(160),description:text(6000),issueType:text(80)}
export const create=z.strictObject({...issue,projectId:id.optional(),projectName:text(100).optional(),
  projectComponentId:id.optional(),projectVersionId:id.optional(),category,priority})
  .refine(data=>!(data.projectId&&data.projectName)&&
    (!(data.projectComponentId||data.projectVersionId)||!!data.projectId),
    {path:['projectId'],message:'Select the project for this component or version'})
export const commands={
  cancel:z.strictObject({version}),
  escalate:z.strictObject({version,reason}),
  edit:z.strictObject({...issue,version}),
  assign:z.strictObject({...target,agentId:id,version,reason:reason.optional()}),
  reassign:z.strictObject({...target,agentId:id,version,reason}),
  priority:z.strictObject({priority,version,reason:reason.optional()}),
  status:z.strictObject({status,version,reason:reason.optional()}),
  resolve:z.strictObject({version,rootCause:text(1200),steps:text(2400),summary:text(1800)}),
  reopen:z.strictObject({version,reason})
}
export const query=z.strictObject({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(10),
  search:z.string().trim().max(160).optional(),
  status:status.optional(),priority:priority.optional(),category:category.optional(),
  departmentId:id.optional(),agentId:id.optional(),unassigned:z.literal('true').optional(),projectId:id.optional(),companyId:id.optional(),mine:z.literal('true').optional(),
  projectComponentId:id.optional(),issueType:text(80).optional(),
  kind:z.enum(['project','general']).optional(),sla:z.enum(['late','soon']).optional(),
  deleted:z.literal('true').optional(),
  from:z.iso.date().optional(),to:z.iso.date().optional(),
  sort:z.enum(['updatedAt','createdAt','responseDeadline']).default('updatedAt')
})

