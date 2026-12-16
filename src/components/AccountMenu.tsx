import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Download,
  LogOut,
  Menu,
  Settings,
  X,
  Home,
  List,
  ShoppingCart,
  HandCoins,
  ChartNoAxesCombined,
  Moon,
  Sun,
  RotateCcw,
  ChevronRight,
} from 'lucide-react';

interface Props {
  email: string;
  onLogout: () => void;
  onExport: () => void;
  conDeudas: boolean;
  conLista: boolean;
}
export default function AccountMenu({ email, onLogout, onExport, conDeudas, conLista }: Props) {
  const [open, setOpen] = useState(false);
  const [light, setLight] = useState(document.documentElement.dataset.theme === 'light');
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const demo = import.meta.env.MODE === 'sites' && !import.meta.env.VITE_LEDGER;
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const links = [
    { path: '/', label: 'Inicio', icon: Home },
    { path: '/transacciones', label: 'Movimientos', icon: List },
    { path: '/plan', label: 'Plan financiero', icon: ChartNoAxesCombined },
    ...(conLista ? [{ path: '/lista', label: 'Listas de compras', icon: ShoppingCart }] : []),
    ...(conDeudas ? [{ path: '/deudas', label: 'Deudas y préstamos', icon: HandCoins }] : []),
    { path: '/configuracion', label: 'Configuración', icon: Settings },
  ];
  function theme() {
    const value = light ? 'dark' : 'light';
    document.documentElement.dataset.theme = value;
    setLight(!light);
    try {
      localStorage.setItem('theme', value);
    } catch {
      /* El tema sigue disponible en memoria. */
    }
  }
  return (
    <div className="account-menu" ref={container}>
      <button
        type="button"
        ref={trigger}
        className="account-menu__trigger"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? 'sections' : undefined}
      >
        {open ? <X size={20} /> : <Menu size={20} />} Menú
      </button>
      {open && (
        <nav className="account-menu__panel" id="sections" aria-label="Todas las secciones">
          <strong className="menu-label">{demo ? 'Modo de prueba' : email}</strong>
          {links.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={() => {
                setOpen(false);
                window.scrollTo(0, 0);
              }}
            >
              <Icon size={18} />
              {label}
              <ChevronRight size={15} />
            </NavLink>
          ))}
          <hr />
          <button type="button" onClick={theme}>
            {light ? <Moon size={18} /> : <Sun size={18} />}Cambiar a tema {light ? 'oscuro' : 'claro'}
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onExport();
            }}
          >
            <Download size={18} />
            Exportar movimientos
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            {demo ? <RotateCcw size={18} /> : <LogOut size={18} />}
            {demo ? 'Reiniciar prueba' : 'Cerrar sesión'}
          </button>
        </nav>
      )}
    </div>
  );
}
