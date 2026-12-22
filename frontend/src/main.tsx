import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom'
import {GoogleOAuthProvider} from '@react-oauth/google'
import '@fontsource-variable/inter'
import './style.css'
import App from './App'
const clientId=import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()
const app=<BrowserRouter><App/></BrowserRouter>
createRoot(document.getElementById('root')!).render(clientId?<GoogleOAuthProvider clientId={clientId}>{app}</GoogleOAuthProvider>:app)
