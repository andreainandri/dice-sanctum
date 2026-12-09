// Gli urti ricavati dal moto: che cosa conta come urto, di che tipo è, e che cosa non lo è.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FISICA } from '../src/physics/config.ts';
import { misureCorte, misureTorre } from '../src/physics/torre.ts';
import { type Urto, Urti } from '../src/physics/urti.ts';
import { geometria } from '../src/shared/dadi.ts';
import { type V3 } from '../src/shared/vettori.ts';

const DT = FISICA.passo;
const G = FISICA.gravita;
const R6 = geometria('d6').raggio;
const corte = misureCorte(FISICA);
const torre = misureTorre(FISICA);
/** Un punto in mezzo alla corte, all'altezza di un d6 posato. */
const IN_CORTE: V3 = [0, R6, (corte.z0 + corte.z1) / 2];
/** La x del centro di un d6 che tocca di vertice la sponda di destra; la torre è larga quanto il vassoio. */
const AL_FIANCO = FISICA.vassoio.larghezza / 2 - R6;

/** Fa correre un dado solo lungo le posizioni date e raccoglie gli urti. */
function corri(posizioni: readonly V3[], dt = DT, altri: readonly V3[] = []): Urto[] {
  const u = new Urti(FISICA, ['d6', ...altri.map(() => 'd6' as const)]);
  return posizioni.flatMap((p) => u.passo([p, ...altri], dt));
}

/** Le posizioni di un moto a velocità che cambia di colpo al passo `quando`: prima `v0`, poi `v1`, con la gravità se `cade`. */
function moto(da: V3, v0: V3, v1: V3, quando: number, passi: number, cade: boolean, dt = DT): V3[] {
  const p: [number, number, number] = [...da];
  let v: [number, number, number] = [...v0];
  const esce: V3[] = [[...p]];
  for (let k = 1; k <= passi; k++) {
    if (k === quando) v = [...v1];
    if (cade) v[1] -= G * dt;
    p[0] += v[0] * dt;
    p[1] += v[1] * dt;
    p[2] += v[2] * dt;
    esce.push([...p]);
  }
  return esce;
}

/**
 * Un urto con la gravità vera: il dado arriva in `tocca` alla fine del passo `quando - 1` con la velocità `arriva`, e
 * al passo `quando` riparte a `parte`. La spinta che la regola ricava è esattamente `parte - arriva`; `moto` senza
 * caduta le aggiunge un passo di gravità verso l'alto, che qui manca.
 */
function caduta(tocca: V3, arriva: V3, parte: V3, quando: number, passi: number, dt = DT): V3[] {
  const v0: V3 = [arriva[0], arriva[1] + (quando - 1) * G * dt, arriva[2]];
  let giu = 0;
  for (let k = 1; k < quando; k++) giu += (v0[1] - k * G * dt) * dt;
  const da: V3 = [tocca[0] - arriva[0] * dt * (quando - 1), tocca[1] - giu, tocca[2] - arriva[2] * dt * (quando - 1)];
  return moto(da, v0, parte, quando, passi, true, dt);
}

/** Somma di vettori. */
const piu = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const SU: V3 = [0, 1, 0];

/**
 * Un rimbalzo che non entra nella superficie, come quelli della fisica: il dado arriva lungo -n a `dentro` cm/s,
 * il suo centro tocca a `contatto` dal punto `piede` (col raggio, tocca di vertice) all'inizio di un passo, e in
 * quel passo riparte lungo n a `fuori` cm/s. Sul velluto i rimbalzi della fisica rendono dal mezzo ai tre quarti
 * di quanto ricevono: qui la metà.
 */
function rimbalzo(piede: V3, n: V3, o: { contatto?: number; dentro?: number; fuori?: number; dt?: number } = {}): V3[] {
  const { contatto = R6, dentro = 120, fuori = dentro / 2, dt = DT } = o;
  const quando = 6;
  const via = contatto + dentro * dt * (quando - 1);
  const da: V3 = [piede[0] + n[0] * via, piede[1] + n[1] * via, piede[2] + n[2] * via];
  return moto(da, [-n[0] * dentro, -n[1] * dentro, -n[2] * dentro], [n[0] * fuori, n[1] * fuori, n[2] * fuori], quando, quando + 6, false, dt);
}

test('un dado in caduta libera non fa urti', () => {
  assert.deepEqual(corri(moto([0, 30, IN_CORTE[2]], [5, -40, 3], [5, -40, 3], 0, 40, true)), []);
});

test('un dado fermo sul fondo non fa urti', () => {
  assert.deepEqual(corri(Array.from({ length: 60 }, () => IN_CORTE)), []);
});

test('un dado che rotola piano non fa urti', () => {
  // Piccoli cambi di velocità a ogni passo, sotto la soglia.
  const p: V3[] = [];
  let x = 0;
  for (let k = 0; k < 80; k++) {
    x += (20 + (k % 2 === 0 ? 6 : -6)) * DT;
    p.push([x, R6, IN_CORTE[2]]);
  }
  assert.deepEqual(corri(p), []);
});

test('un rimbalzo sul fondo della corte è un urto sul fondo', () => {
  const urti = corri(rimbalzo([3, 0, IN_CORTE[2]], SU));
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'fondo');
  assert.equal(urti[0]!.nellaTorre, false);
  assert.ok(urti[0]!.forza > 0.3 && urti[0]!.forza < 1, `forza ${urti[0]!.forza}`);
  assert.ok(Math.abs(urti[0]!.lato - 3 / (FISICA.vassoio.larghezza / 2)) < 0.05);
});

test('un urto più violento suona più forte, fino a 1', () => {
  const sulFondo = (dentro: number, fuori: number) => corri(rimbalzo([0, 0, IN_CORTE[2]], SU, { dentro, fuori }))[0]!;
  const piano = sulFondo(40, 15);
  const forte = sulFondo(120, 60);
  const fortissimo = sulFondo(400, 200);
  assert.ok(piano.forza < forte.forza && forte.forza < fortissimo.forza);
  assert.equal(fortissimo.forza, 1);
});

test('un colpo di lato contro la sponda è legno', () => {
  const urti = corri(moto([AL_FIANCO - 150 * DT * 5, R6, IN_CORTE[2]], [150, 0, 0], [-70, 0, 0], 6, 12, false));
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'sponda');
});

test('un rimbalzo sul fondo che nello stesso passo struscia la sponda di lato è velluto', () => {
  // Il fondo spinge in su (180) e la sponda, più piano, di lato (135): coseno 0,80 dalla verticale.
  const arriva: V3 = [60, -120, 0];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta([AL_FIANCO, R6, IN_CORTE[2]], arriva, piu(arriva, [-135, 180, 0]), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'fondo', `passo ${dt}`);
  }
});

test('un colpo contro la sponda col dado che nello stesso passo tocca il fondo, più piano, è legno', () => {
  // La sponda spinge di lato (200) e il fondo in su (170): coseno 0,65 dalla verticale.
  const arriva: V3 = [150, -60, 0];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta([AL_FIANCO, R6, IN_CORTE[2]], arriva, piu(arriva, [-200, 170, 0]), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'sponda', `passo ${dt}`);
  }
});

test('un colpo di lato accanto a un altro dado è resina', () => {
  const vicino: V3 = [1.9 * R6 + 150 * DT * 5, R6, IN_CORTE[2]];
  const urti = corri(moto([0, R6, IN_CORTE[2]], [150, 0, 0], [-40, 0, 0], 6, 12, false), DT, [vicino]);
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'dado');
});

/** La quota del profilo di sopra fra i suoi primi due punti, a questa z. */
function quota(profilo: readonly (readonly [number, number])[], z: number): number {
  const [da, a] = profilo as [readonly [number, number], readonly [number, number]];
  return da[1] + ((a[1] - da[1]) * (z - da[0])) / (a[0] - da[0]);
}

// La rampa d'uscita coi numeri scritti qui: scende da 6,5 cm, sulla sponda di fondo, a 0 sotto l'arco, in 10 cm.
const RAMPA_ALTA = 6.5;
const RAMPA_LUNGA = 10;
const N_RAMPA: V3 = [0, RAMPA_LUNGA / Math.hypot(RAMPA_LUNGA, RAMPA_ALTA), RAMPA_ALTA / Math.hypot(RAMPA_LUNGA, RAMPA_ALTA)];
/** Giù per la rampa, verso la corte. */
const GIU_PER_LA_RAMPA: V3 = [0, -N_RAMPA[2], N_RAMPA[1]];
/** Il punto della rampa a questa z (e a questa x). */
const sullaRampa = (z: number, x = 0): V3 => [x, (RAMPA_ALTA * (torre.z2 - z)) / RAMPA_LUNGA, z];
/** a lungo la normale della rampa più b giù per la rampa. */
const lungo = (a: number, b: number): V3 => [0, N_RAMPA[1] * a + GIU_PER_LA_RAMPA[1] * b, N_RAMPA[2] * a + GIU_PER_LA_RAMPA[2] * b];

test('la rampa d\'uscita ha le misure scritte in queste prove', () => {
  assert.equal(FISICA.torre.rampa, RAMPA_ALTA);
  assert.equal(torre.z2 - torre.z0, RAMPA_LUNGA);
});

test('un rimbalzo di vertice sul fondo è velluto anche quando a fine passo il dado si è già alzato, e a sessanta fotogrammi', () => {
  for (const dt of [DT, 1 / 60]) {
    for (const dentro of [80, 120, 300]) {
      const urti = corri(rimbalzo([0, 0, IN_CORTE[2]], SU, { dentro, dt }), dt);
      const dove = `passo ${dt}, ${dentro} cm/s`;
      assert.equal(urti.length, 1, dove);
      assert.equal(urti[0]!.tipo, 'fondo', dove);
      assert.equal(urti[0]!.nellaTorre, false, dove);
    }
  }
});

test('un rimbalzo sulla rampa d\'uscita è velluto, in alto, a metà e in basso, di vertice e a sessanta fotogrammi', () => {
  for (const z of [torre.z0 + 1.5, (torre.z0 + torre.z2) / 2, torre.z2 - 3]) {
    for (const dt of [DT, 1 / 60]) {
      for (const dentro of [80, 120, 300]) {
        const urti = corri(rimbalzo(sullaRampa(z), N_RAMPA, { dentro, dt }), dt);
        const dove = `z ${z}, passo ${dt}, ${dentro} cm/s`;
        assert.equal(urti.length, 1, dove);
        assert.equal(urti[0]!.tipo, 'fondo', dove);
        assert.equal(urti[0]!.nellaTorre, true, dove);
      }
    }
  }
});

test('sulla rampa un dado che la risale e ci rimbalza, frenato dall\'attrito, è velluto', () => {
  // L'attrito del legno della fisica (0,2: nella fisica la rampa è come gli scivoli) spinge il dado giù per la rampa:
  // la spinta pende oltre la normale, verso la corte, e dalla verticale dista più di quanto la regola concede al
  // fondo (coseno 0,71); dalla normale della rampa poco (0,98).
  const piede = sullaRampa((torre.z0 + torre.z2) / 2);
  const tocca: V3 = [0, piede[1] + R6 * N_RAMPA[1], piede[2] + R6 * N_RAMPA[2]];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, lungo(-120, -100), lungo(60, -100 + 0.2 * 180), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'fondo', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, true, `passo ${dt}`);
  }
});

test('nella torre, a un raggio e mezzo dalla rampa, un colpo lungo la sua normale è legno', () => {
  // Il dado non tocca la rampa: la spinta gliela dà un altro corpo, uno scivolo o una parete. Appena oltre la
  // soglia della distanza, perché una rampa messa più in alto nel codice non passi.
  for (const z of [torre.z0 + 1.5, (torre.z0 + torre.z2) / 2, torre.z2 - 3]) {
    for (const dt of [DT, 1 / 60]) {
      const urti = corri(rimbalzo(sullaRampa(z), N_RAMPA, { contatto: 1.5 * R6, dt }), dt);
      const dove = `z ${z}, passo ${dt}`;
      assert.equal(urti.length, 1, dove);
      assert.equal(urti[0]!.tipo, 'sponda', dove);
      assert.equal(urti[0]!.nellaTorre, true, dove);
    }
  }
});

test('sulla rampa, contro la sponda di fondo, il colpo è legno, anche con l\'attrito del legno', () => {
  // Il dado scende verso l'angolo fra la rampa e la sponda di fondo, il centro a un raggio da tutte e due, e batte
  // la sponda: la sponda lo rimanda indietro e, con l'attrito (0,2 dei 220 cm/s del colpo), gli toglie la caduta.
  // La spinta pende dalla normale della rampa più di quanto la regola concede (coseno 0,70).
  const z = torre.z0 + R6;
  const tocca: V3 = [0, sullaRampa(z)[1] + R6 / N_RAMPA[1], z];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, [0, -40, -150], [0, 4, 70], 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'sponda', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, true, `passo ${dt}`);
  }
});

test('nell\'angolo fra la rampa e la sponda di fondo, un colpo dato dalla sponda insieme alla rampa, e più forte, è legno', () => {
  // Nello stesso passo la sponda spinge il dado verso la corte (150) e la rampa lungo la sua normale (86): la spinta
  // sta a coseno 0,80 dalla normale della rampa, sotto la soglia della rampa e sopra quella del fondo.
  const z = torre.z0 + R6;
  const tocca: V3 = [0, sullaRampa(z)[1] + R6 / N_RAMPA[1], z];
  const spinta = piu([0, 0, 150], [0, 86 * N_RAMPA[1], 86 * N_RAMPA[2]]);
  const arriva: V3 = [0, -40, -150];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, arriva, piu(arriva, spinta), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'sponda', `passo ${dt}`);
  }
});

test('sulla rampa un rimbalzo che nello stesso passo struscia la parete di fianco è velluto', () => {
  // La rampa spinge lungo la sua normale (180) e la parete, più piano, di lato (87): coseno 0,90 dalla normale.
  const piede = sullaRampa((torre.z0 + torre.z2) / 2, AL_FIANCO);
  const tocca: V3 = [AL_FIANCO, piede[1] + R6 * N_RAMPA[1], piede[2] + R6 * N_RAMPA[2]];
  const arriva = piu([60, 0, 0], lungo(-120, 0));
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, arriva, piu(arriva, piu([-87, 0, 0], lungo(180, 0))), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'fondo', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, true, `passo ${dt}`);
  }
});

test('sulla rampa, di lato contro la parete, il colpo è legno', () => {
  const z = (torre.z0 + torre.z2) / 2;
  const x = AL_FIANCO - 150 * DT * 5;
  const piede = sullaRampa(z, x);
  const da: V3 = [x, piede[1] + R6 * N_RAMPA[1], z + R6 * N_RAMPA[2]];
  const urti = corri(moto(da, [150, 0, 0], [-70, 0, 0], 6, 12, false));
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'sponda');
  assert.equal(urti[0]!.nellaTorre, true);
});

test('due dadi che si urtano sulla rampa fanno resina', () => {
  const z = (torre.z0 + torre.z2) / 2;
  const sopra = (x: number): V3 => {
    const piede = sullaRampa(z, x);
    return [x, piede[1] + R6 * N_RAMPA[1], z + R6 * N_RAMPA[2]];
  };
  const urti = corri(moto(sopra(0), [150, 0, 0], [-40, 0, 0], 6, 12, false), DT, [sopra(1.6 * R6 + 150 * DT * 5)]);
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'dado');
  assert.equal(urti[0]!.nellaTorre, true);
});

test('a cavallo della faccia della torre un rimbalzo dall\'alto resta velluto, appena dentro e appena fuori', () => {
  for (const z of [torre.z2 - 0.3, torre.z2 + 0.3]) {
    for (const dt of [DT, 1 / 60]) {
      const piede: V3 = z < torre.z2 ? sullaRampa(z) : [0, 0, z];
      const urti = corri(rimbalzo(piede, SU, { dt }), dt);
      const dove = `z ${z}, passo ${dt}`;
      assert.equal(urti.length, 1, dove);
      assert.equal(urti[0]!.tipo, 'fondo', dove);
      assert.equal(urti[0]!.nellaTorre, z < torre.z2, dove);
    }
  }
});

test('appena dentro l\'arco, un dado che scende dalla rampa e batte di spigolo sul fondo della corte è velluto', () => {
  // Il centro è ancora nella torre, tre decimi prima della faccia, e lo spigolo davanti tocca il fondo: la spinta è
  // quella del fondo, in su, con l'attrito del velluto (0,425 dei 180 cm/s del colpo) che frena il dado. Dalla
  // normale della rampa dista troppo (coseno 0,56); dalla verticale poco.
  const tocca: V3 = [0, 1.4, torre.z2 - 0.3];
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, [0, -120, 80], [0, 60, 80 - 0.425 * 180], 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'fondo', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, true, `passo ${dt}`);
  }
});

test('appena fuori dall\'arco, un dado che torna verso la torre e batte il piede della rampa è velluto', () => {
  // Il dado tocca la rampa mezzo centimetro prima del suo piede col centro già nella corte, e l'attrito del legno
  // della fisica (0,2) lo frena in salita: la spinta è quella della rampa, e dalla verticale dista più di quanto la
  // regola concede al fondo (coseno 0,71).
  const piede = sullaRampa(torre.z2 - 0.5);
  const tocca: V3 = [0, piede[1] + R6 * N_RAMPA[1], piede[2] + R6 * N_RAMPA[2]];
  assert.ok(tocca[2] > torre.z2, 'il centro è nella corte');
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(caduta(tocca, lungo(-120, -60), lungo(60, -60 + 0.2 * 180), 6, 12, dt), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'fondo', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, false, `passo ${dt}`);
  }
});

test('a sessanta fotogrammi conta anche la fine del passo: il dado che arriva veloce e tocca tardi è velluto, sul fondo e sulla rampa', () => {
  // Il dado scende a 240 cm/s, tocca a metà fotogramma e riparte piano: all'inizio del fotogramma è a 2 cm dal
  // vertice che tocca, alla fine a 3 decimi. Sulla rampa i 3 decimi si contano lungo la sua normale.
  const dt = 1 / 60;
  const d = R6 + 1.97;
  const lungoN = [d + 240 * dt, d, d - 100 * dt, d - 100 * dt + 36 * dt, d - 100 * dt + 72 * dt];
  for (const [piede, n, torreSi] of [[[0, 0, IN_CORTE[2]], SU, false], [sullaRampa((torre.z0 + torre.z2) / 2), N_RAMPA, true]] as const) {
    const urti = corri(
      lungoN.map((q): V3 => [piede[0] + n[0] * q, piede[1] + n[1] * q, piede[2] + n[2] * q]),
      dt,
    );
    assert.equal(urti.length, 1, `nella torre ${torreSi}`);
    assert.equal(urti[0]!.tipo, 'fondo', `nella torre ${torreSi}`);
    assert.equal(urti[0]!.nellaTorre, torreSi);
  }
});

test('a sessanta fotogrammi un rimbalzo in fondo alla rampa che in un passo esce dalla torre è velluto', () => {
  // Il dado scende la rampa e la tocca di vertice due centimetri prima della faccia della torre; nel fotogramma
  // dopo il rimbalzo è già fuori, più in alto di quanto il fondo della corte concede. Conta la distanza dalla rampa
  // all'inizio del passo; la fine, lontana dal fondo e dalla rampa, non conta.
  const dt = 1 / 60;
  const piede = sullaRampa(torre.z2 - 2);
  const tocca: V3 = [0, piede[1] + R6 * N_RAMPA[1], piede[2] + R6 * N_RAMPA[2]];
  const dentro = lungo(-80, 80);
  const fuori = lungo(40, 80);
  const da: V3 = [0, tocca[1] - 2 * dentro[1] * dt, tocca[2] - 2 * dentro[2] * dt];
  const passi = moto(da, dentro, fuori, 3, 6, false, dt);
  assert.ok(passi[2]![2] < torre.z2 && passi[3]![2] > torre.z2 && passi[3]![1] > 1.3 * R6, 'il passo del rimbalzo esce dalla torre, lontano dal fondo');
  const urti = corri(passi, dt);
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'fondo');
  assert.equal(urti[0]!.nellaTorre, false);
});

test('nella torre un dado che rimbalza su uno scivolo è legno, anche sullo scivolo più basso', () => {
  const scivolo = torre.scivoli[torre.scivoli.length - 1]!;
  const z = (scivolo[0]![0] + scivolo[1]![0]) / 2;
  for (const dt of [DT, 1 / 60]) {
    const urti = corri(rimbalzo([0, quota(scivolo, z), z], SU, { dt }), dt);
    assert.equal(urti.length, 1, `passo ${dt}`);
    assert.equal(urti[0]!.tipo, 'sponda', `passo ${dt}`);
    assert.equal(urti[0]!.nellaTorre, true, `passo ${dt}`);
  }
});

test('un dado spostato a mano non fa urti per il salto', () => {
  const u = new Urti(FISICA, ['d6']);
  const urti: Urto[] = [];
  const cade = moto([0, 30, IN_CORTE[2]], [0, -50, 0], [0, -50, 0], 0, 10, true);
  for (const p of cade) urti.push(...u.passo([p], DT));
  u.salta(0);
  for (const p of moto([8, 31, torre.z0 + 2], [0, -60, 0], [0, -60, 0], 0, 10, true)) urti.push(...u.passo([p], DT));
  assert.deepEqual(urti, []);
});

test('lo stesso rimbalzo si riconosce anche a sessanta fotogrammi al secondo', () => {
  const urti = corri(rimbalzo([0, 0, IN_CORTE[2]], SU, { dt: 1 / 60 }), 1 / 60);
  assert.equal(urti.length, 1);
  assert.equal(urti[0]!.tipo, 'fondo');
});

test('due urti dello stesso dado a un passo di distanza suonano una volta sola, salvo che il secondo sia ben più forte', () => {
  // Due cambi di velocità uguali, a un passo l'uno dall'altro.
  const uguali: V3[] = [];
  const piuForte: V3[] = [];
  const v = [60, -20, 60, -20];
  const w = [60, -20, 300, -20];
  let x = 0;
  let y = 0;
  for (let k = 0; k < 12; k++) {
    x += (k < 4 ? v[0]! : k === 4 ? v[1]! : k === 5 ? v[2]! : v[3]!) * DT;
    y += (k < 4 ? w[0]! : k === 4 ? w[1]! : k === 5 ? w[2]! : w[3]!) * DT;
    uguali.push([x, R6, IN_CORTE[2]]);
    piuForte.push([y, R6, IN_CORTE[2]]);
  }
  assert.equal(corri(uguali).length, 1);
  assert.equal(corri(piuForte).length, 2);
});
