'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import PageShell, { PageIntro, card, inputClass, labelClass, secondaryButton } from '@/components/PageShell';
import { useCart } from '@/Context/CartContext';
import { useCurrency } from '@/Context/CurrencyContext';
import { useCanDraw, useSpecies } from '@/lib/species';
import { getWoodSwatch } from '@/lib/woodGrain';
import { boardFeetRect, roundBoardFeet } from '@/lib/pricing';
import { quotedLineLabel, useQuote } from '@/lib/useQuote';
import { buildCutList } from '@/lib/cutList';

const STORAGE_KEY = 'timberCalculator';
const LIMITS = { lengthFt: 24, widthIn: 48, thicknessIn: 24, quantity: 999 };
// Actual sizes of common nominal lumber.
const NOMINAL = [
  { label: '1×4', w: 3.5, t: 0.75 }, { label: '1×6', w: 5.5, t: 0.75 }, { label: '1×8', w: 7.25, t: 0.75 },
  { label: '1×12', w: 11.25, t: 0.75 }, { label: '2×4', w: 3.5, t: 1.5 }, { label: '2×6', w: 5.5, t: 1.5 },
  { label: '2×8', w: 7.25, t: 1.5 }, { label: '4×4', w: 3.5, t: 3.5 },
];
const STOCK_LENGTHS = [6, 8, 10, 12, 16];

// Rows added in the browser count up from here. The starting rows use fixed
// ids so the server-rendered HTML matches the first browser render.
let nextId = 1000;
const newRow = (row = {}) => ({ id: nextId++, name: '', quantity: '1', lengthFt: '', widthIn: '', thicknessIn: '', ...row });
const exampleRows = () => EXAMPLE_ROWS.map((row, i) => ({ id: i + 1, quantity: '1', ...row }));
const EXAMPLE_ROWS = [
  { name: 'Table top board', quantity: '5', lengthFt: '6', widthIn: '7.25', thicknessIn: '1.5' },
  { name: 'Apron', quantity: '4', lengthFt: '2.5', widthIn: '3.5', thicknessIn: '0.75' },
  { name: 'Leg', quantity: '4', lengthFt: '2.4', widthIn: '3.5', thicknessIn: '3.5' },
];

const parsePositive = (value, max) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
};

const validateRow = (row) => {
  const quantity = Number(row.quantity);
  const errors = {};
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.quantity) errors.quantity = `1 to ${LIMITS.quantity}`;
  if (parsePositive(row.lengthFt, LIMITS.lengthFt) === null) errors.lengthFt = `Up to ${LIMITS.lengthFt} ft`;
  if (parsePositive(row.widthIn, LIMITS.widthIn) === null) errors.widthIn = `Up to ${LIMITS.widthIn} in`;
  if (parsePositive(row.thicknessIn, LIMITS.thicknessIn) === null) errors.thicknessIn = `Up to ${LIMITS.thicknessIn} in`;
  return errors;
};

const isBlank = (row) => !row.name && !row.lengthFt && !row.widthIn && !row.thicknessIn;
const fmtIn = (inches) => `${Math.round(inches * 100) / 100}"`;

export default function CalculatorPage() {
  const speciesList = useSpecies();
  const canDraw = useCanDraw();
  const swatchOf = (s) => (canDraw ? getWoodSwatch(s) : '');
  const { addCustomToCart } = useCart();
  const { currency, status: currencyStatus, formatMoney } = useCurrency();

  const [rows, setRows] = useState(exampleRows);
  const [speciesKey, setSpeciesKey] = useState('oak');
  const [wastePercent, setWastePercent] = useState('15');
  const [stockLengthFt, setStockLengthFt] = useState(8);
  const [kerfIn, setKerfIn] = useState('0.125');
  const [restored, setRestored] = useState(false);
  const [added, setAdded] = useState(false);

  // Remember the list in this browser between visits.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && Array.isArray(saved.rows) && saved.rows.length) {
        /* eslint-disable react-hooks/set-state-in-effect -- restoring browser storage after mount */
        setRows(saved.rows.slice(0, 100).map((r) => newRow({
          name: String(r.name ?? '').slice(0, 80),
          quantity: String(r.quantity ?? '1'),
          lengthFt: String(r.lengthFt ?? ''),
          widthIn: String(r.widthIn ?? ''),
          thicknessIn: String(r.thicknessIn ?? ''),
        })));
        if (typeof saved.speciesKey === 'string') setSpeciesKey(saved.speciesKey);
        if (saved.wastePercent !== undefined) setWastePercent(String(saved.wastePercent));
        if (STOCK_LENGTHS.includes(saved.stockLengthFt)) setStockLengthFt(saved.stockLengthFt);
        if (saved.kerfIn !== undefined) setKerfIn(String(saved.kerfIn));
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      // Nothing saved, or storage blocked.
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        rows: rows.map(({ id, ...r }) => r),
        speciesKey, wastePercent, stockLengthFt, kerfIn,
      }));
    } catch {
      // not remembered
    }
  }, [restored, rows, speciesKey, wastePercent, stockLengthFt, kerfIn]);

  const species = speciesList.find((s) => s.key === speciesKey) || speciesList[0];
  const waste = Math.min(100, Math.max(0, Number(wastePercent) || 0));
  const kerf = Math.min(0.5, Math.max(0, Number(kerfIn) || 0));

  const analysis = useMemo(() => {
    const lines = rows.map((row) => {
      if (isBlank(row)) return { row, blank: true, errors: {} };
      const errors = validateRow(row);
      if (Object.keys(errors).length) return { row, errors };
      const part = {
        name: row.name.trim() || 'Part',
        quantity: Number(row.quantity),
        lengthFt: Number(row.lengthFt),
        widthIn: Number(row.widthIn),
        thicknessIn: Number(row.thicknessIn),
      };
      const boardFeet = boardFeetRect(part.lengthFt, part.widthIn, part.thicknessIn) * part.quantity;
      return { row, errors, part, boardFeet };
    });
    const parts = lines.filter((l) => l.part).map((l) => l.part);
    const netBoardFeet = roundBoardFeet(lines.reduce((sum, l) => sum + (l.boardFeet || 0), 0));
    const totalBoardFeet = roundBoardFeet(netBoardFeet * (1 + waste / 100));
    return {
      lines,
      parts,
      netBoardFeet,
      totalBoardFeet,
      hasErrors: lines.some((l) => !l.blank && Object.keys(l.errors).length),
      cutList: buildCutList(parts, { stockLengthFt, kerfIn: kerf }),
    };
  }, [rows, waste, stockLengthFt, kerf]);

  const canAdd = analysis.parts.length > 0 && !analysis.hasErrors;

  // The order line exactly as the cart will send it; the server prices it.
  const customItem = useMemo(() => (canAdd ? {
    species: species.key,
    source: 'calculator',
    label: 'Cut list',
    waste_percent: waste,
    pieces: analysis.parts.map((p) => ({
      shape: 'rect', name: p.name, quantity: p.quantity,
      length_ft: p.lengthFt, width_in: p.widthIn, thickness_in: p.thicknessIn,
    })),
  } : null), [canAdd, species.key, waste, analysis.parts]);
  const quoteItems = useMemo(() => (customItem ? [{ kind: 'custom', quantity: 1, ...customItem }] : []), [customItem]);
  const priced = useQuote(quoteItems, currency, { enabled: currencyStatus !== 'loading' });
  const shownQuote = priced.quote || priced.lastQuote;
  const pricedLine = shownQuote?.items?.[0];

  const updateRow = (id, field, value) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  const applyNominal = (id, label) => {
    const size = NOMINAL.find((n) => n.label === label);
    if (size) setRows((prev) => prev.map((r) => (r.id === id ? { ...r, widthIn: String(size.w), thicknessIn: String(size.t) } : r)));
  };

  const addToCart = () => {
    if (!canAdd) return;
    addCustomToCart({
      name: `Cut list (${species.name})`,
      summary: `${analysis.parts.length} part type${analysis.parts.length === 1 ? '' : 's'} · ${analysis.totalBoardFeet.toFixed(2)} board ft incl. ${waste}% waste`,
      custom: customItem,
    });
    setAdded(true);
  };

  const downloadCsv = () => {
    const escape = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['Part', 'Quantity', 'Length (ft)', 'Width (in)', 'Thickness (in)', 'Board feet']];
    analysis.lines.filter((l) => l.part).forEach(({ part, boardFeet }) => {
      lines.push([part.name, part.quantity, part.lengthFt, part.widthIn, part.thicknessIn, boardFeet.toFixed(3)]);
    });
    lines.push([], ['Net board feet', '', '', '', '', analysis.netBoardFeet.toFixed(3)]);
    lines.push([`Waste allowance ${waste}%`, '', '', '', '', analysis.totalBoardFeet.toFixed(3)]);
    lines.push([], [`Stock boards (${stockLengthFt} ft)`, 'Board', 'Cuts', 'Offcut (in)']);
    analysis.cutList.groups.forEach((g) => g.boards.forEach((b, i) => {
      lines.push([`${fmtIn(g.widthIn)} x ${fmtIn(g.thicknessIn)}`, i + 1, b.cuts.map((c) => `${c.name} ${fmtIn(c.lengthIn)}`).join('; '), b.offcutIn.toFixed(2)]);
    }));
    const url = URL.createObjectURL(new Blob([lines.map((l) => l.map(escape).join(',')).join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cut_list.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const fieldClass = (error) => `${inputClass} ${error ? 'border-red-500 focus:ring-red-500/50' : ''}`;

  return (
    <PageShell width="max-w-7xl">
      <PageIntro eyebrow="Plan your project" title="Board-foot & cut-list calculator">
        List the parts you need. We work out the board feet, the price, and how many stock boards cover the job.
      </PageIntro>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <section className="lg:col-span-2 space-y-6">
          {/* Species and settings */}
          <div className={`${card} p-6 space-y-6`}>
            <div>
              <span className={labelClass}>Wood species</span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Wood species">
                {speciesList.map((s) => (
                  <button
                    key={s.key}
                    role="radio"
                    aria-checked={species.key === s.key}
                    onClick={() => setSpeciesKey(s.key)}
                    className={`flex items-center gap-2 rounded-full border pl-1 pr-3 py-1 text-sm transition-colors ${species.key === s.key ? 'border-orange-500 bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200' : 'border-stone-200 dark:border-stone-700 hover:border-stone-400'}`}
                  >
                    <span className="w-6 h-6 rounded-full bg-cover border border-black/10" style={{ backgroundColor: s.color, backgroundImage: swatchOf(s) && `url(${swatchOf(s)})` }} />
                    {s.name}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">{species.price ? `${formatMoney(species.price)} per board foot` : 'Loading price…'}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="waste" className={labelClass}>Waste allowance (%)</label>
                <input id="waste" type="number" min="0" max="100" step="1" inputMode="decimal" value={wastePercent} onChange={(e) => setWastePercent(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="stock" className={labelClass}>Stock board length</label>
                <select id="stock" value={stockLengthFt} onChange={(e) => setStockLengthFt(Number(e.target.value))} className={inputClass}>
                  {STOCK_LENGTHS.map((l) => <option key={l} value={l}>{l} ft</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="kerf" className={labelClass}>Saw kerf (in)</label>
                <input id="kerf" type="number" min="0" max="0.5" step="0.0625" inputMode="decimal" value={kerfIn} onChange={(e) => setKerfIn(e.target.value)} className={inputClass} />
              </div>
            </div>
          </div>

          {/* Parts */}
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-serif">Parts</h2>
              <span className="text-xs text-stone-500">Actual (finished) sizes</span>
            </div>
            <div className="space-y-4">
              {analysis.lines.map(({ row, errors, boardFeet }, index) => (
                <fieldset key={row.id} className="rounded-xl border border-stone-200 dark:border-stone-800 p-4">
                  <legend className="sr-only">Part {index + 1}</legend>
                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-3 items-end">
                    <div className="col-span-2 sm:col-span-4">
                      <label htmlFor={`name-${row.id}`} className={labelClass}>Part name</label>
                      <input id={`name-${row.id}`} value={row.name} maxLength={80} placeholder={`Part ${index + 1}`} onChange={(e) => updateRow(row.id, 'name', e.target.value)} className={inputClass} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor={`qty-${row.id}`} className={labelClass}>Qty</label>
                      <input id={`qty-${row.id}`} type="number" min="1" max="999" step="1" inputMode="numeric" value={row.quantity} onChange={(e) => updateRow(row.id, 'quantity', e.target.value)} className={fieldClass(errors.quantity)} aria-invalid={!!errors.quantity} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor={`len-${row.id}`} className={labelClass}>Length (ft)</label>
                      <input id={`len-${row.id}`} type="number" min="0" step="0.1" inputMode="decimal" value={row.lengthFt} onChange={(e) => updateRow(row.id, 'lengthFt', e.target.value)} className={fieldClass(errors.lengthFt)} aria-invalid={!!errors.lengthFt} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor={`w-${row.id}`} className={labelClass}>Width (in)</label>
                      <input id={`w-${row.id}`} type="number" min="0" step="0.25" inputMode="decimal" value={row.widthIn} onChange={(e) => updateRow(row.id, 'widthIn', e.target.value)} className={fieldClass(errors.widthIn)} aria-invalid={!!errors.widthIn} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor={`t-${row.id}`} className={labelClass}>Thick (in)</label>
                      <input id={`t-${row.id}`} type="number" min="0" step="0.25" inputMode="decimal" value={row.thicknessIn} onChange={(e) => updateRow(row.id, 'thicknessIn', e.target.value)} className={fieldClass(errors.thicknessIn)} aria-invalid={!!errors.thicknessIn} />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-2">
                      <label htmlFor={`nom-${row.id}`} className="text-stone-500">Lumber size</label>
                      <select id={`nom-${row.id}`} value="" onChange={(e) => applyNominal(row.id, e.target.value)} className="rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 py-1 text-sm">
                        <option value="">Choose…</option>
                        {NOMINAL.map((n) => <option key={n.label} value={n.label}>{n.label} ({n.w}&quot; × {n.t}&quot;)</option>)}
                      </select>
                    </div>
                    <div className="flex items-center gap-4">
                      {Object.keys(errors).length > 0 ? (
                        <span className="text-red-600 dark:text-red-400">
                          {Object.entries(errors).map(([field, msg]) => `${{ quantity: 'Qty', lengthFt: 'Length', widthIn: 'Width', thicknessIn: 'Thickness' }[field]}: ${msg}`).join(' · ')}
                        </span>
                      ) : boardFeet !== undefined ? (
                        <span className="font-mono text-stone-600 dark:text-stone-300">{boardFeet.toFixed(2)} bf</span>
                      ) : null}
                      <button onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== row.id) : [newRow()]))} className="inline-flex items-center gap-1 text-stone-500 hover:text-red-600" aria-label={`Remove part ${index + 1}`}>
                        <Trash2 className="w-4 h-4" /> Remove
                      </button>
                    </div>
                  </div>
                </fieldset>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button onClick={() => setRows((prev) => (prev.length >= 100 ? prev : [...prev, newRow()]))} className={secondaryButton}>
                <Plus className="w-4 h-4" /> Add part
              </button>
              <button onClick={() => setRows([newRow()])} className="text-sm text-stone-500 hover:text-stone-900 dark:hover:text-white px-2">Clear all</button>
            </div>
          </div>

          {/* Cut list */}
          <div className={`${card} p-6`}>
            <div className="flex items-center justify-between gap-4 mb-1">
              <h2 className="text-xl font-serif">Cut list</h2>
              <button onClick={downloadCsv} disabled={!analysis.parts.length} className="inline-flex items-center gap-1 text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white disabled:opacity-50">
                <Download className="w-4 h-4" /> CSV
              </button>
            </div>
            <p className="text-sm text-stone-500 dark:text-stone-400 mb-4">
              Boards of {stockLengthFt} ft needed if you buy standard lengths, allowing {kerf}&quot; per saw cut. Longest parts go first.
            </p>
            {analysis.parts.length === 0 ? (
              <p className="text-sm text-stone-500">Add a part with all its sizes to see the cut list.</p>
            ) : (
              <div className="space-y-5">
                {analysis.cutList.tooLong.length > 0 && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    Longer than a {stockLengthFt} ft board: {analysis.cutList.tooLong.map((p) => p.name).join(', ')}. Choose a longer stock length.
                  </p>
                )}
                {analysis.cutList.groups.map((group) => (
                  <div key={`${group.widthIn}x${group.thicknessIn}`}>
                    <h3 className="text-sm font-semibold mb-2">
                      {fmtIn(group.widthIn)} × {fmtIn(group.thicknessIn)} boards: {group.boards.length}
                    </h3>
                    <ol className="space-y-2">
                      {group.boards.map((board, i) => {
                        const stockIn = stockLengthFt * 12;
                        return (
                          <li key={i} className="text-xs">
                            <div className="flex h-7 w-full overflow-hidden rounded-md border border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800" aria-hidden="true">
                              {board.cuts.map((cut, j) => (
                                <div key={j} className="h-full border-r-2 border-white dark:border-stone-950 flex items-center px-1.5 overflow-hidden whitespace-nowrap text-[10px] font-medium text-stone-900" style={{ width: `${(cut.lengthIn / stockIn) * 100}%`, backgroundColor: species.color, backgroundImage: swatchOf(species) && `url(${swatchOf(species)})`, backgroundSize: 'cover' }}>
                                  <span className="bg-white/80 rounded px-1">{fmtIn(cut.lengthIn)}</span>
                                </div>
                              ))}
                            </div>
                            <p className="mt-1 text-stone-600 dark:text-stone-400">
                              Board {i + 1}: {board.cuts.map((c) => `${c.name} ${fmtIn(c.lengthIn)}`).join(', ')}. Offcut {fmtIn(board.offcutIn)}.
                            </p>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Summary */}
        <aside className="bg-stone-900 text-white dark:bg-white dark:text-stone-900 rounded-3xl p-8 shadow-2xl h-fit lg:sticky lg:top-28">
          <p className="text-xs uppercase tracking-[0.2em] text-white/60 dark:text-stone-500">Estimate</p>
          <h2 className="text-2xl font-serif mb-6">{species.name}</h2>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-white/70 dark:text-stone-500">Parts</dt><dd className="font-semibold">{analysis.parts.reduce((n, p) => n + p.quantity, 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-white/70 dark:text-stone-500">Net board feet</dt><dd className="font-semibold font-mono">{analysis.netBoardFeet.toFixed(2)}</dd></div>
            <div className="flex justify-between"><dt className="text-white/70 dark:text-stone-500">With {waste}% waste</dt><dd className="font-semibold font-mono">{analysis.totalBoardFeet.toFixed(2)}</dd></div>
            <div className="flex justify-between"><dt className="text-white/70 dark:text-stone-500">Stock boards ({stockLengthFt} ft)</dt><dd className="font-semibold">{analysis.cutList.boardCount}</dd></div>
            <div className="h-px bg-white/10 dark:bg-stone-200/60" />
            <div className="flex justify-between text-lg"><dt className="font-semibold">Price</dt><dd className={`font-bold ${priced.status === 'loading' ? 'opacity-60' : ''}`} aria-live="polite">{quotedLineLabel(priced, pricedLine, formatMoney)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-white/60 dark:text-stone-500">
            {pricedLine?.rate_per_board_foot ? `Board feet × ${formatMoney(pricedLine.rate_per_board_foot)}. ` : ''}Priced by our server. Tax and shipping at checkout.
          </p>
          {priced.status === 'error' && <p className="mt-2 text-xs text-red-300 dark:text-red-600" role="alert">{priced.error}</p>}
          <button onClick={addToCart} disabled={!canAdd} className="mt-6 w-full inline-flex items-center justify-center gap-2 bg-white text-stone-900 dark:bg-stone-900 dark:text-white py-3 rounded-xl font-semibold hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            <ShoppingBag className="w-4 h-4" /> Add to cart
          </button>
          {analysis.hasErrors && <p className="mt-3 text-xs text-red-300 dark:text-red-600">Fix the highlighted sizes first.</p>}
          {added && (
            <p className="mt-3 text-sm text-green-300 dark:text-green-700" role="status">
              Added. <Link href="/cart" className="underline underline-offset-2 font-semibold">View cart</Link>
            </p>
          )}
        </aside>
      </div>
    </PageShell>
  );
}
