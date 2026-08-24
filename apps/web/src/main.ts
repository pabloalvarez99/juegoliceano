import './style.css';
import { FutbolLibreApp } from './app.js';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing application root');
new FutbolLibreApp(root).start();
