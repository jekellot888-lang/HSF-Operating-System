import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/prototype.css';
import './styles/app.css';
import './styles/desk.css';
import './styles/orbit.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
