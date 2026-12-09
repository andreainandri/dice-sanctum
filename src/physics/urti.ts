// Gli urti dei dadi, ricavati dal loro moto: a ogni passo si guarda di quanto è cambiata la velocità di
// ogni dado oltre a quello che fa la gravità, e un cambio brusco è un urto. Servono al suono. Non si chiede
// niente al motore della fisica: bastano le posizioni, quindi valgono allo stesso modo per un lancio che
// si sta simulando e per la ripresa di un lancio del master, che arriva già fatta.

import { type Forma, geometria } from '../shared/dadi.ts';
import { type V3 } from '../shared/vettori.ts';
import { type ConfigFisica } from './config.ts';
import { misureTorre } from './torre.ts';

/**
 * Che cosa ha toccato il dado: il velluto (il fondo della corte e la rampa d'uscita della torre, che ne è foderata), il
 * legno (sponde, scivoli, pareti), un altro dado.
 */
export type TipoUrto = 'fondo' | 'sponda' | 'dado';

export interface Urto {
  /** L'indice del dado. */
  dado: number;
  tipo: TipoUrto;
  /** Da 0 a 1. */
  forza: number;
  /** Dove, lungo la larghezza del vassoio: da -1 (sinistra) a 1 (destra). */
  lato: number;
  /** Dentro la torre, dove il dado non si vede. */
  nellaTorre: boolean;
}

/**
 * Le soglie, in centimetri al secondo di velocità cambiata in un passo: sotto `minima` un urto non si
 * sente (un dado che rotola ne fa tanti piccoli), da `piena` in su suona a tutta forza. `riposo` è il
 * tempo minimo, in secondi, fra due urti dello stesso dado, salvo che il secondo sia ben più forte.
 */
const SOGLIE = { minima: 24, piena: 280, riposo: 0.03, piuForte: 1.5 } as const;
/** Due dadi si toccano se i centri distano meno della somma dei raggi per questo fattore. */
const VICINI = 1.08;
/**
 * Quanto la spinta di un urto sul velluto sta lungo la sua normale, come coseno. Per la rampa è più stretto: nella
 * torre il legno le sta intorno. Misurato sui lanci: con 0,85 la rampa resta velluto in quasi tutti i suoi urti, e il
 * legno della torre detto velluto cala di oltre due quinti rispetto a 0,75.
 */
const LUNGO = { fondo: 0.75, rampa: 0.85 } as const;

interface Memoria {
  p: V3 | null;
  v: V3 | null;
  /** Secondi dall'ultimo urto che ha suonato, e la sua forza. */
  daUltimo: number;
  ultima: number;
}

export class Urti {
  private readonly raggi: number[];
  private readonly memoria: Memoria[];
  private readonly gravita: number;
  private readonly mezzaLarghezza: number;
  private readonly facciata: number;
  /** La rampa d'uscita, dentro la torre: il suo profilo di sopra, da (z, y) a (z, y), e la sua normale, come (y, z). */
  private readonly rampa: { da: readonly [number, number]; a: readonly [number, number]; normale: readonly [number, number] };

  constructor(cfg: ConfigFisica, forme: readonly Forma[]) {
    this.raggi = forme.map((f) => geometria(f).raggio);
    this.memoria = forme.map(() => ({ p: null, v: null, daUltimo: Infinity, ultima: 0 }));
    this.gravita = cfg.gravita;
    this.mezzaLarghezza = cfg.vassoio.larghezza / 2;
    const torre = misureTorre(cfg);
    this.facciata = torre.z2;
    const [da, a] = torre.rampa as [readonly [number, number], readonly [number, number]];
    const lunga = Math.hypot(a[0] - da[0], a[1] - da[1]);
    this.rampa = { da, a, normale: [(a[0] - da[0]) / lunga, (da[1] - a[1]) / lunga] };
  }

  /** Il dado è stato spostato (ritirato, o lasciato cadere alla sua ondata): il suo moto ricomincia da capo. */
  salta(dado: number): void {
    const m = this.memoria[dado];
    if (!m) return;
    m.p = null;
    m.v = null;
  }

  /** Le posizioni dei dadi dopo un passo lungo `dt` secondi: rende gli urti avvenuti in quel passo. */
  passo(posizioni: readonly V3[], dt: number): Urto[] {
    const urti: Urto[] = [];
    posizioni.forEach((p, i) => {
      const m = this.memoria[i];
      if (!m) return;
      m.daUltimo += dt;
      const prima = m.p;
      const vPrima = m.v;
      m.p = p;
      if (!prima) return;
      const v: V3 = [(p[0] - prima[0]) / dt, (p[1] - prima[1]) / dt, (p[2] - prima[2]) / dt];
      m.v = v;
      if (!vPrima) return;
      // Quello che la velocità ha fatto in più della caduta libera: la spinta di ciò che il dado ha toccato.
      const spinta: V3 = [v[0] - vPrima[0], v[1] - vPrima[1] + this.gravita * dt, v[2] - vPrima[2]];
      // Un dado fermo sul fondo riceve a ogni passo la spinta che lo regge: non è un urto, e si toglie.
      const quanta = Math.hypot(spinta[0], spinta[1], spinta[2]) - this.gravita * dt;
      if (quanta < SOGLIE.minima) return;
      const forza = Math.min(1, (quanta - SOGLIE.minima) / (SOGLIE.piena - SOGLIE.minima)) ** 0.7;
      if (m.daUltimo < SOGLIE.riposo && forza < m.ultima * SOGLIE.piuForte) return;
      m.daUltimo = 0;
      m.ultima = forza;
      const nellaTorre = p[2] < this.facciata;
      const raggio = this.raggi[i]!;
      // Il velluto è il fondo della corte, che comincia sotto l'arco, e la rampa d'uscita della torre, che ci scende.
      // L'urto è sul velluto se spinge quasi tutto lungo la normale dell'uno o dell'altra e il dado gli sta addosso.
      // Le distanze sono dal velluto vero: dal fondo, che per un centro ancora nella torre comincia dall'angolo sotto
      // l'arco, e dalla rampa, che finisce in quell'angolo. Vicino all'arco il dado può avere il centro sopra l'una e
      // battere sull'altro: decide la direzione della spinta. Della distanza conta la più corta fra l'inizio e la fine
      // del passo: a fine passo il dado rimbalzato si è già alzato (nella ripresa del master, a 1/60, del doppio), e
      // in un passo può uscire dalla torre. Nella torre, più in alto della rampa, ci sono gli scivoli, di legno; le
      // pareti accanto alla rampa (la sponda di fondo e i fianchi) se ne distinguono soltanto per la direzione della
      // spinta.
      // I limiti. Per come è fatta la regola: un dado che batte insieme la sponda di fondo e la rampa suona di velluto
      // anche quando la sponda spinge un po' di più (lungo le due normali, fino a 1,24 volte la rampa); un dado veloce
      // che tocca a metà di un passo lungo, lontano dal velluto all'inizio e alla fine del passo, suona di legno (nei
      // lanci misurati gli urti forti sul velluto sono velluto tutti). Misurati sui lanci: fra due dadi suona di
      // velluto, nella corte, da circa uno su quattro a quasi uno su due dei colpi deboli, e nella torre poco più di un
      // colpo su trenta; il legno della torre suona di velluto in poco più di un urto su ottanta.
      const lungo = ([ny, nz]: readonly [number, number], coseno: number) => spinta[1] * ny + spinta[2] * nz > coseno * (quanta + this.gravita * dt);
      const addosso = (distanza: (q: V3) => number) => Math.min(distanza(prima), distanza(p)) < raggio * 1.3;
      const daSotto =
        (lungo([1, 0], LUNGO.fondo) && addosso((q) => this.dalFondo(q))) || (lungo(this.rampa.normale, LUNGO.rampa) && addosso((q) => this.dallaRampa(q)));
      const toccaUnDado = posizioni.some((q, j) => j !== i && Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < (raggio + this.raggi[j]!) * VICINI);
      let tipo: TipoUrto;
      if (daSotto) tipo = 'fondo';
      else if (toccaUnDado) tipo = 'dado';
      else tipo = 'sponda';
      urti.push({ dado: i, tipo, forza, lato: Math.max(-1, Math.min(1, p[0] / this.mezzaLarghezza)), nellaTorre });
    });
    return urti;
  }

  /** Quanto dista il centro del dado dal fondo della corte: da un centro nella torre, l'angolo sotto l'arco. */
  private dalFondo(q: V3): number {
    return q[2] < this.facciata ? Math.hypot(this.facciata - q[2], q[1]) : q[1];
  }

  /** Quanto dista il centro del dado dalla rampa d'uscita, un segmento nel piano z-y dalla sponda di fondo all'arco. */
  private dallaRampa(q: V3): number {
    const { da, a } = this.rampa;
    const dz = a[0] - da[0];
    const dy = a[1] - da[1];
    const f = Math.min(1, Math.max(0, ((q[2] - da[0]) * dz + (q[1] - da[1]) * dy) / (dz * dz + dy * dy)));
    return Math.hypot(q[2] - da[0] - f * dz, q[1] - da[1] - f * dy);
  }
}
