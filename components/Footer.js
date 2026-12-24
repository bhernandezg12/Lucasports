import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Banknote, Camera, MapPin, MessageCircle, Package } from 'lucide-react';
import styles from './Footer.module.css';

const shopLinks = [
  { href: '/', label: 'Inicio' },
  { href: '/productos', label: 'Catálogo' },
  { href: '/ofertas', label: 'Ofertas' },
  { href: '/productos?cat=Infantil', label: 'Infantil' },
  { href: '/productos?cat=Retro', label: 'Retro' },
  { href: '/contacto', label: 'Contacto' },
];

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className="container-wide">
        <div className={styles.grid}>
          <div className={styles.brand}>
            <Link href="/" className={styles.brandLink}>
              <Image src="/lucasports-logo-oscuro.webp" alt="" width={84} height={84}
                sizes="(max-width: 640px) 64px, 84px" className={styles.logo} />
              <span className={styles.brandName}>LUCASPORTS</span>
            </Link>
            <p className={styles.description}>
              Camisetas de fútbol, uniformes infantiles y diseños retro de clubes y selecciones.
            </p>
          </div>

          <nav aria-label="Tienda, pie de página">
            <h2 className={styles.heading}>Tienda</h2>
            <ul className={styles.links}>
              {shopLinks.map(({ href, label }) => (
                <li key={href}><Link href={href}>{label}</Link></li>
              ))}
            </ul>
          </nav>

          <div className={styles.contact}>
            <h2 className={styles.heading}>Contacto</h2>
            <ul className={styles.details}>
              <li>
                <a href="https://wa.me/573174721539" target="_blank" rel="noreferrer"
                  className={styles.whatsapp} aria-label="WhatsApp 317 472 1539">
                  <MessageCircle size={16} aria-hidden="true" /> 317 472 1539
                </a>
              </li>
              <li><MapPin size={16} aria-hidden="true" /> Manizales, Caldas</li>
              <li><Package size={16} aria-hidden="true" /> Envíos nacionales</li>
              <li><Banknote size={16} aria-hidden="true" /> Pago contra entrega</li>
            </ul>
            <a href="https://www.instagram.com/lucasportsoficial/" target="_blank" rel="noreferrer"
              className={styles.social}>
              <Camera size={16} aria-hidden="true" /> Instagram
            </a>
          </div>
        </div>

        <div className={styles.bottom}>
          <p>© {new Date().getFullYear()} Lucasports · Manizales, Colombia</p>
          <a href="https://ingeniatec.vercel.app/" target="_blank" rel="noreferrer" className={styles.credit}>
            Hecho por <strong>Ingeniatec</strong> <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
