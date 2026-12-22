import axios from 'axios'
export const api=axios.create({baseURL:import.meta.env.VITE_API_URL,timeout:10000,withCredentials:true})
export function errorText(error:unknown){
  return axios.isAxiosError(error) && error.response?.data?.message || 'Unable to reach support services. Try again.'
}
export type Account={id:string,name:string,email:string,role:'CUSTOMER'|'SUPPORT_AGENT'|'ADMIN'}

