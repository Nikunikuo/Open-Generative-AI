import './style.css';
import { Header } from './components/Header.js';
import { ImageStudio } from './components/ImageStudio.js';

const app = document.querySelector('#app');
app.innerHTML = '';
app.appendChild(Header());
const main = document.createElement('main');
main.id = 'content-area';
main.className = 'flex-1 relative w-full overflow-hidden flex flex-col bg-app-bg';
main.appendChild(ImageStudio());
app.appendChild(main);
