'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronLeft, ChevronRight, MessageCircle, Pause, Play, Shirt } from 'lucide-react';
import styles from './HeroCarousel.module.css';

const ROTATION_DELAY = 8500;

const SLIDES_FALLBACK = [
  { id: 'fb-1', tag: 'Nuevo · Temporada 26/27', titulo: 'Las Grandes Ligas Están de Vuelta',
    subtitulo: 'Camisetas oficiales de tus clubes favoritos.', cta: 'Explorar tienda',
    href: '/productos', imageUrl: '', liga: 'TEMPORADA 26/27' },
  { id: 'fb-2', tag: 'Selecciones', titulo: 'Viste los Colores de tu País',
    subtitulo: 'Las camisetas de las selecciones rumbo al Mundial 2026.', cta: 'Ver selecciones',
    href: '/productos?cat=Selecciones', imageUrl: '', liga: 'INTERNACIONAL' },
  { id: 'fb-3', tag: 'Retro · Coleccionista', titulo: 'Camisetas Clásicas que Marcaron Época',
    subtitulo: 'Rediseños vintage de los partidos que nunca olvidarás.', cta: 'Ver retro',
    href: '/productos?cat=Retro', imageUrl: '', liga: 'COLECCIÓN RETRO' },
  { id: 'fb-4', tag: 'Preventa · LaLiga', titulo: 'LaLiga 26/27 en Preventa',
    subtitulo: 'Reserva la camiseta de tu club antes del kickoff.', cta: 'Ver LaLiga',
    href: '/productos?cat=LaLiga', imageUrl: '', liga: 'LALIGA' },
  { id: 'fb-5', tag: 'Envío nacional', titulo: 'Pago Contra Entrega en Toda Colombia',
    subtitulo: 'Recibe tu camiseta en tu casa y paga al recibir.', cta: 'Cómo pedir',
    href: '/contacto', imageUrl: '', liga: 'ENVÍOS' },
];

export default function HeroCarousel({ productos = [], slidesAdmin = [] }) {
  let slides;
  if (slidesAdmin.length > 0) {
    slides = slidesAdmin.slice(0, 8).map(sl => ({
      id: sl.id,
      tag: sl.tag,
      titulo: sl.titulo || 'Lucasports',
      subtitulo: sl.subtitulo || '',
      cta: sl.cta || 'Ver más',
      href: sl.href || '/productos',
      imageUrl: sl.imageUrl || '',
      liga: sl.liga?.trim(),
      precio: sl.precio,
    }));
  } else if (productos.length > 0) {
    slides = productos.slice(0, 5).map(p => ({
      id: p.id,
      tag: p.liga || p.categoria || 'Nuevo · 26/27',
      titulo: p.nombre,
      subtitulo: p.descripcion?.slice(0, 130) || 'Camiseta oficial de la temporada 26/27.',
      cta: 'Ver producto',
      href: `/productos/${p.id}`,
      imageUrl: p.imageUrls?.[0] || p.imageUrl || '',
      liga: (p.liga || p.categoria || 'TEMPORADA 26/27').toUpperCase(),
      precio: p.precio,
    }));
  } else {
    slides = SLIDES_FALLBACK;
  }

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const total = slides.length;
  const actual = index % total;
  const slide = slides[actual];

  useEffect(() => {
    if (total < 2 || paused || interacting || focusWithin) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer;
    function schedule() {
      clearTimeout(timer);
      if (!motion.matches && !document.hidden) {
        timer = setTimeout(() => setIndex(current => current + 1), ROTATION_DELAY);
      }
    }
    schedule();
    motion.addEventListener('change', schedule);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      motion.removeEventListener('change', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [index, total, paused, interacting, focusWithin]);

  function goTo(position) {
    setIndex((position + total) % total);
    setPaused(true);
  }

  const cornerLabel = slide.liga?.replace(/^\$+(?=\d)/, '
  const price = Number(slide.precio);

  return (
    <section className={styles.hero} aria-label="Destacados de LUCASPORTS">
      <div
        className={styles.frame}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setInteracting(true); }}
        onPointerLeave={() => setInteracting(false)}
        onFocus={() => setFocusWithin(true)}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
        }}
      >
        <div id="lucasports-featured" className={styles.slide} aria-live={paused ? 'polite' : 'off'}>
          <div key={slide.id} className={styles.media}>
            {slide.imageUrl ? (
              <>
                {/* Both layers reuse the same photo. The foreground keeps the full product visible. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.ambient} src={slide.imageUrl} alt="" aria-hidden="true" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.photo} src={slide.imageUrl} alt={slide.titulo}
                  fetchPriority={actual === 0 ? 'high' : 'auto'} />
              </>
            ) : <Shirt className={styles.placeholder} aria-hidden="true" size={112} strokeWidth={1} />}
            {imageLabel && <span className={styles.imageLabel}>{imageLabel}</span>}
          </div>

          <div className={styles.content}>
            <div className={styles.copy}>
              {slide.tag && <p className={styles.tag}>{slide.tag}</p>}
              <h1 className={styles.title}>{slide.titulo}</h1>
              {slide.subtitulo && <p className={styles.description}>{slide.subtitulo}</p>}
              {price > 0 && (
                <p className={styles.price}>
                  {new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(price)}
                </p>
              )}
              <div className={styles.actions}>
                <Link href={slide.href} className={styles.primary}>
                  {slide.cta} <ArrowUpRight size={17} aria-hidden="true" />
                </Link>
                <a href="https://wa.me/573174721539?text=Hola%20Lucasports!%20Quiero%20info"
                  target="_blank" rel="noreferrer" className={styles.secondary}>
                  <MessageCircle size={17} aria-hidden="true" /> WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>

        {total > 1 && (
          <div className={styles.controls} aria-label="Controles del carrusel" role="group">
            <div className={styles.indicators}>
              {slides.map((item, position) => (
                <button key={item.id} type="button" className={styles.indicator}
                  aria-current={position === actual ? 'true' : undefined}
                  aria-label={`Ver oferta ${position + 1}: ${item.titulo}`} aria-controls="lucasports-featured"
                  onClick={() => goTo(position)} />
              ))}
            </div>
            <div className={styles.navigation}>
              <button type="button" className={styles.rotation}
                aria-label={paused ? 'Reanudar rotación' : 'Pausar rotación'}
                onClick={() => setPaused(value => !value)}>
                {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
              </button>
              <button type="button" aria-label="Anterior" aria-controls="lucasports-featured" onClick={() => goTo(actual - 1)}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Siguiente" aria-controls="lucasports-featured" onClick={() => goTo(actual + 1)}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
);
  const imageLabel = cornerLabel &&
    cornerLabel.toLowerCase() !== slide.tag?.trim().toLowerCase() &&
    !slide.subtitulo?.toLowerCase().includes(cornerLabel.toLowerCase()) ? cornerLabel : null;
  const price = Number(slide.precio);

  return (
    <section className={styles.hero} aria-label="Destacados de LUCASPORTS">
      <div
        className={styles.frame}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setInteracting(true); }}
        onPointerLeave={() => setInteracting(false)}
        onFocus={() => setFocusWithin(true)}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusWithin(false);
        }}
      >
        <div id="lucasports-featured" className={styles.slide} aria-live={paused ? 'polite' : 'off'}>
          <div key={slide.id} className={styles.media}>
            {slide.imageUrl ? (
              <>
                {/* Both layers reuse the same photo. The foreground keeps the full product visible. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.ambient} src={slide.imageUrl} alt="" aria-hidden="true" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.photo} src={slide.imageUrl} alt={slide.titulo}
                  fetchPriority={actual === 0 ? 'high' : 'auto'} />
              </>
            ) : <Shirt className={styles.placeholder} aria-hidden="true" size={112} strokeWidth={1} />}
            {imageLabel && <span className={styles.imageLabel}>{imageLabel}</span>}
          </div>

          <div className={styles.content}>
            <div className={styles.copy}>
              {slide.tag && <p className={styles.tag}>{slide.tag}</p>}
              <h1 className={styles.title}>{slide.titulo}</h1>
              {slide.subtitulo && <p className={styles.description}>{slide.subtitulo}</p>}
              {price > 0 && (
                <p className={styles.price}>
                  {new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(price)}
                </p>
              )}
              <div className={styles.actions}>
                <Link href={slide.href} className={styles.primary}>
                  {slide.cta} <ArrowUpRight size={17} aria-hidden="true" />
                </Link>
                <a href="https://wa.me/573174721539?text=Hola%20Lucasports!%20Quiero%20info"
                  target="_blank" rel="noreferrer" className={styles.secondary}>
                  <MessageCircle size={17} aria-hidden="true" /> WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>

        {total > 1 && (
          <div className={styles.controls} aria-label="Controles del carrusel" role="group">
            <div className={styles.indicators}>
              {slides.map((item, position) => (
                <button key={item.id} type="button" className={styles.indicator}
                  aria-current={position === actual ? 'true' : undefined}
                  aria-label={`Ver oferta ${position + 1}: ${item.titulo}`} aria-controls="lucasports-featured"
                  onClick={() => goTo(position)} />
              ))}
            </div>
            <div className={styles.navigation}>
              <button type="button" className={styles.rotation}
                aria-label={paused ? 'Reanudar rotación' : 'Pausar rotación'}
                onClick={() => setPaused(value => !value)}>
                {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
              </button>
              <button type="button" aria-label="Anterior" aria-controls="lucasports-featured" onClick={() => goTo(actual - 1)}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button type="button" aria-label="Siguiente" aria-controls="lucasports-featured" onClick={() => goTo(actual + 1)}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
