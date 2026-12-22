import {z} from 'zod'
import {id,filters} from './directory.js'
import {legacyProjectStatuses,projectStatuses} from '../models/directory.js'

export const normalizeStatus=value=>legacyProjectStatuses[value]??value
export const status=z.enum([...projectStatuses,...Object.keys(legacyProjectStatuses)]).transform(normalizeStatus)
const text=max=>z.string().trim().max(max)
const tags=z.array(text(80).min(1)).max(30)
const url=z.union([z.literal(''),z.url({protocol:/^https?$/}).max(500).refine(value=>{
  const parsed=new URL(value)
  return !parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash
},'Use a document URL without credentials, query parameters or fragments')])
export const project=z.strictObject({
  projectName:text(100).min(2),projectKey:z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9-]{1,19}$/).optional(),
  companyId:id.optional(),status,description:text(300).optional(),detailedDescription:text(3000).optional(),
  projectType:text(100).optional(),owner:text(100).optional(),projectManager:text(100).optional(),
  startDate:z.iso.date().nullable().optional(),expectedEndDate:z.iso.date().nullable().optional(),
  domain:text(100).optional(),technologyStack:tags.optional(),languages:tags.optional(),
  frontend:tags.optional(),backend:tags.optional(),database:tags.optional(),frameworks:tags.optional(),
  infrastructure:text(1000).optional(),deployment:text(1000).optional(),repositoryUrl:url.optional(),
  apiDocumentationUrl:url.optional(),technicalDocumentationUrl:url.optional(),
  objectives:text(2000).optional(),scope:text(2000).optional(),technicalNotes:text(2000).optional(),
  dependencies:text(2000).optional(),limitations:text(2000).optional(),additionalInformation:text(2000).optional(),
  departmentIds:z.array(id).max(30).optional(),shareTechnicalDetails:z.boolean().optional()
}).refine(v=>!v.startDate||!v.expectedEndDate||v.startDate<=v.expectedEndDate,
  {path:['expectedEndDate'],message:'Expected completion must be after the start'})
export const createProject=project.safeExtend({companyId:id})
export const component=z.strictObject({
  name:text(100).min(2),description:text(1500),category:text(80),departmentId:id.nullable(),
  leadId:id.nullable(),status:z.enum(['ACTIVE','ON_HOLD','RETIRED'])
})
export const release=z.strictObject({
  name:text(100).min(2),number:text(40).min(1),releaseDate:z.iso.date().nullable(),
  status:z.enum(['PLANNED','RELEASED','RETIRED']),releaseNotes:text(3000),description:text(1500)
})
export const projectFilters=filters.omit({active:true}).extend({
  deleted:z.literal('true').optional(),
  status:status.optional(),sort:z.enum(['updatedAt','projectName','startDate']).default('updatedAt')
})
