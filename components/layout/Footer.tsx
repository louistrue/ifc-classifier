"use client";

import React from "react";
import { useTranslation } from "react-i18next";

const Footer: React.FC = () => {
  const { t } = useTranslation();

  return (
    <footer className="hidden md:block bg-transparent text-[var(--color-text)] py-1 relative overflow-hidden">
      <div className="bg-gradient-to-t from-[hsl(var(--background,_0_0%_100%))]/60 to-transparent pointer-events-auto">
        <div className="px-4 py-1 flex flex-col items-center justify-center lg:justify-between lg:flex-row relative z-10">
          {/* Desktop: Side-by-side layout */}
          <div className="flex flex-col lg:flex-row items-center space-y-1 lg:space-y-0 lg:space-x-6 text-sm">
            <a
              href="https://github.com/louistrue/ifc-classifier"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View our GitHub repository"
              className="flex items-center hover:text-[var(--color-primary)] transition-colors duration-300"
            >
              {/* Path from Octicons; icon sets such as lucide no longer ship brand marks. */}
              <svg
                viewBox="0 0 16 16"
                width={16}
                height={16}
                fill="currentColor"
                className="mr-1.5"
                aria-hidden="true"
              >
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8" />
              </svg>
              <span>GitHub</span>
            </a>
            <a
              href="https://www.lt.plus"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Visit our website"
              className="hover:text-[var(--color-primary)] hover:underline transition-colors duration-300"
            >
              lt.plus
            </a>
          </div>
          <div className="text-xs text-[var(--color-text-muted)] mt-1 lg:mt-0 text-center">
            <a
              href="https://buymeacoffee.com/louistrue"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('footer.buyMeCoffee')}
              className="hover:text-[var(--color-primary)] transition-colors duration-300 inline-flex items-center"
            >
              <span>{t('footer.madeBy')}</span>
              <img
                src="/icons8-buy-me-a-coffee-100.png"
                alt={t('footer.buyMeCoffee')}
                className="w-6 h-6 mx-1"
              />
              <span>{t('footer.coffeeBillMessage')}</span>
              <img
                src="/icons8-buy-me-a-coffee-100.png"
                alt={t('footer.buyMeCoffee')}
                className="w-6 h-6 ml-1"
              />
            </a>
          </div>
          <div className="text-xs text-[var(--color-text-muted)] mt-1 lg:mt-0 text-center lg:text-right">
            <span>© {new Date().getFullYear()} </span>
            <a
              href="https://www.gnu.org/licenses/agpl-3.0.en.html"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View AGPL-3.0 License terms"
              className="font-medium hover:text-[var(--color-primary)] hover:underline transition-colors duration-300"
            >
              AGPL-3.0
            </a>
            <span> {t('footer.license')}</span>
          </div>
        </div>
      </div>
      <style jsx global>{`
        footer {
          color: var(--color-text);
        }
        footer a:hover {
          color: var(--color-primary);
        }

        /* Wave animation - hidden on mobile for better performance */
        footer::before {
          content: "";
          position: absolute;
          top: 0;
          left: 0;
          width: 200%;
          height: 100%;
          z-index: 0;
          background-image: linear-gradient(
            90deg,
            var(--color-primary-wave-start, hsla(217, 91%, 60%, 0.18)),
            var(--color-primary-wave-end, hsla(217, 91%, 60%, 0.12)),
            var(--color-primary-wave-start, hsla(217, 91%, 60%, 0.18))
          );
          background-size: 50% 100%;
          animation: waveAnimation 25s linear infinite;
        }

        /* Hide wave animation on mobile devices */
        @media (max-width: 640px) {
          footer::before {
            display: none;
          }
          
          /* Ensure footer has minimal height on mobile */
          footer {
            min-height: auto;
          }
        }

        @keyframes waveAnimation {
          0% {
            background-position: 0% 0%;
          }
          100% {
            background-position: 100% 0%;
          }
        }

        /* Mobile-specific optimizations */
        @media (max-width: 768px) {
          /* Mobile footer is now handled by separate div - no additional styles needed */
          footer {
            /* Ensure minimal height on mobile */
            min-height: auto;
          }
        }

        /* 
          CSS Variables (ensure these are defined in your global styles):
          --background (as HSL values, e.g., 0 0% 100% for white, 240 10% 3.9% for dark gray)
          --primary-hsl (e.g., 217 91% 60%)
          --color-primary-wave-start (e.g., hsla(var(--primary-hsl), 0.18))
          --color-primary-wave-end (e.g., hsla(var(--primary-hsl), 0.12))
          --color-text
          --color-primary
          --color-text-muted
          --border
        */
      `}</style>
    </footer>
  );
};

export default Footer;
