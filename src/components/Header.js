export function Header() {
  const header = document.createElement('header');
  header.className = 'w-full flex flex-col z-50 sticky top-0';

  const navBar = document.createElement('div');
  navBar.className =
    'w-full h-16 bg-black flex items-center justify-between px-4 md:px-6 border-b border-white/5 backdrop-blur-md bg-opacity-95';

  const leftPart = document.createElement('div');
  leftPart.className = 'flex items-center gap-8';

  const logoContainer = document.createElement('div');
  logoContainer.className = 'cursor-pointer hover:scale-110 transition-transform';
  logoContainer.innerHTML = `
        <div class="w-8 h-8 bg-white rounded-lg flex items-center justify-center p-1.5 shadow-lg">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L2 7L12 12L22 7L12 2Z" fill="black"/>
                <path d="M2 17L12 22L22 17" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M2 12L12 17L22 12" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        </div>
    `;

  const title = document.createElement('span');
  title.className = 'text-[13px] font-bold text-white';
  title.textContent = 'Imagen 3';

  leftPart.appendChild(logoContainer);
  leftPart.appendChild(title);

  navBar.appendChild(leftPart);
  navBar.appendChild(document.createElement('div'));
  header.appendChild(navBar);

  return header;
}
