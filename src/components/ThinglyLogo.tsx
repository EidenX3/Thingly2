import { useStore } from '../context/StoreContext.tsx';

interface ThinglyLogoProps {
  className?: string;
}

export function ThinglyLogo({ className = 'h-8 w-auto' }: ThinglyLogoProps) {
  const { theme } = useStore();
  const src = theme === 'dark' ? '/thingly-logo-dark.svg' : '/thingly-logo-light.svg';

  return (
    <img
      src={src}
      alt="Thingly"
      className={`block select-none shrink-0 object-contain ${className}`}
    />
  );
}
