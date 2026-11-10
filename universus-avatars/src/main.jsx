import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AlignmentCheck from './components/AlignmentCheck.jsx'

// Ferramenta interna de conferência de arte: abra /?alinhar
const alinhar = new URLSearchParams(window.location.search).has('alinhar')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {alinhar ? <AlignmentCheck /> : <App />}
  </StrictMode>,
)