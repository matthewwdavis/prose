// Species and gene names in italics (Format ▸ Species and Genes…): as you type, on paste, and from
// Check for Submission's Fix. Species: a built-in list (model organisms, crops and trees, and
// their pathogens), the ones you've italicized yourself (learned), and the
// ones your references' titles italicize; their short forms (A. thaliana) once the full name is
// known. A genus alone only when you've italicized it alone. Genes: only your own list, since gene
// and protein conventions differ by organism. Backspace straight after puts back what was typed.
// Text in code, links, citations or a tracked deletion isn't touched. (Browser-free: the tests
// import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";
import { blockText, typeOnAsBefore, plainAfter } from "./housestyle.js";

const N = schema.nodes, M = schema.marks;

export const SPECIES = `
Arabidopsis thaliana; Arabidopsis lyrata; Arabidopsis halleri; Arabidopsis arenosa; Capsella rubella; Capsella bursa-pastoris;
Brassica napus; Brassica rapa; Brassica oleracea; Brassica juncea; Raphanus sativus; Camelina sativa; Eutrema salsugineum;
Nicotiana benthamiana; Nicotiana tabacum; Nicotiana attenuata; Solanum lycopersicum; Solanum tuberosum; Solanum pennellii;
Solanum melongena; Capsicum annuum; Petunia hybrida; Oryza sativa; Oryza glaberrima; Zea mays; Triticum aestivum; Triticum turgidum;
Triticum urartu; Aegilops tauschii; Hordeum vulgare; Secale cereale; Avena sativa; Sorghum bicolor; Setaria viridis; Setaria italica;
Panicum virgatum; Pennisetum glaucum; Brachypodium distachyon; Saccharum officinarum; Miscanthus sinensis; Glycine max;
Phaseolus vulgaris; Pisum sativum; Medicago truncatula; Medicago sativa; Lotus japonicus; Cicer arietinum; Arachis hypogaea;
Vigna unguiculata; Vigna radiata; Lens culinaris; Vicia faba; Trifolium repens; Gossypium hirsutum; Gossypium raimondii;
Gossypium arboreum; Theobroma cacao; Coffea arabica; Coffea canephora; Camellia sinensis; Vitis vinifera; Malus domestica;
Pyrus communis; Prunus persica; Prunus dulcis; Prunus avium; Prunus armeniaca; Prunus mume; Fragaria vesca; Rosa chinensis;
Rubus idaeus; Citrus sinensis; Citrus clementina; Citrus reticulata; Citrus limon; Poncirus trifoliata; Juglans regia; Juglans nigra;
Juglans microcarpa; Juglans hindsii; Carya illinoinensis; Corylus avellana; Castanea sativa; Castanea dentata; Castanea mollissima;
Quercus robur; Quercus lobata; Quercus suber; Fagus sylvatica; Betula pendula; Populus trichocarpa; Populus tremula;
Populus deltoides; Salix purpurea; Eucalyptus grandis; Pinus taeda; Pinus pinaster; Pinus sylvestris; Picea abies; Picea glauca;
Pseudotsuga menziesii; Sequoia sempervirens; Ginkgo biloba; Cycas revoluta; Amborella trichopoda; Nymphaea colorata;
Selaginella moellendorffii; Physcomitrium patens; Physcomitrella patens; Marchantia polymorpha; Ceratopteris richardii;
Azolla filiculoides; Chlamydomonas reinhardtii; Volvox carteri; Klebsormidium nitens; Ostreococcus tauri; Pistacia vera;
Pistacia integerrima; Pistacia atlantica; Pistacia terebinthus; Pistacia lentiscus; Pistacia chinensis; Pistacia khinjuk;
Mangifera indica; Anacardium occidentale; Olea europaea; Ficus carica; Punica granatum; Phoenix dactylifera; Cocos nucifera;
Elaeis guineensis; Musa acuminata; Musa balbisiana; Ananas comosus; Carica papaya; Persea americana; Manihot esculenta;
Ipomoea batatas; Ipomoea nil; Dioscorea alata; Colocasia esculenta; Beta vulgaris; Spinacia oleracea; Chenopodium quinoa;
Amaranthus hypochondriacus; Fagopyrum esculentum; Helianthus annuus; Lactuca sativa; Cichorium intybus; Artemisia annua;
Chrysanthemum morifolium; Daucus carota; Apium graveolens; Coriandrum sativum; Cucumis sativus; Cucumis melo; Citrullus lanatus;
Cucurbita pepo; Cucurbita maxima; Cannabis sativa; Humulus lupulus; Linum usitatissimum; Sesamum indicum; Ricinus communis;
Jatropha curcas; Hevea brasiliensis; Mimulus guttatus; Antirrhinum majus; Striga hermonthica; Cuscuta campestris; Silene latifolia;
Mesembryanthemum crystallinum; Kalanchoe fedtschenkoi; Utricularia gibba; Spirodela polyrhiza; Lemna minor; Zostera marina;
Asparagus officinalis; Allium cepa; Allium sativum; Phalaenopsis equestris; Lilium longiflorum; Nelumbo nucifera;
Aquilegia coerulea; Papaver somniferum; Eschscholzia californica;
Escherichia coli; Bacillus subtilis; Bacillus thuringiensis; Staphylococcus aureus; Streptococcus pneumoniae; Streptococcus pyogenes;
Mycobacterium tuberculosis; Mycobacterium smegmatis; Pseudomonas aeruginosa; Pseudomonas syringae; Pseudomonas fluorescens;
Pseudomonas putida; Agrobacterium tumefaciens; Agrobacterium rhizogenes; Rhizobium radiobacter; Rhodococcus fascians;
Rhodococcus erythropolis; Streptomyces coelicolor; Streptomyces scabies; Xanthomonas campestris; Xanthomonas oryzae;
Xanthomonas citri; Ralstonia solanacearum; Erwinia amylovora; Pectobacterium carotovorum; Dickeya dadantii; Xylella fastidiosa;
Clavibacter michiganensis; Sinorhizobium meliloti; Rhizobium leguminosarum; Mesorhizobium loti; Bradyrhizobium japonicum;
Azospirillum brasilense; Vibrio cholerae; Vibrio fischeri; Salmonella enterica; Shigella flexneri; Klebsiella pneumoniae;
Listeria monocytogenes; Helicobacter pylori; Campylobacter jejuni; Legionella pneumophila; Clostridioides difficile;
Clostridium botulinum; Bacteroides fragilis; Bacteroides thetaiotaomicron; Lactobacillus plantarum; Lactiplantibacillus plantarum;
Lactococcus lactis; Bifidobacterium longum; Caulobacter crescentus; Synechococcus elongatus; Prochlorococcus marinus;
Anabaena variabilis; Nostoc punctiforme; Deinococcus radiodurans; Thermus thermophilus; Corynebacterium glutamicum;
Zymomonas mobilis; Burkholderia cepacia; Acinetobacter baumannii; Enterococcus faecalis; Neisseria meningitidis;
Haemophilus influenzae; Borrelia burgdorferi; Treponema pallidum; Chlamydia trachomatis; Wolbachia pipientis; Buchnera aphidicola;
Spiroplasma citri; Haloferax volcanii; Sulfolobus acidocaldarius; Methanococcus maripaludis; Pyrococcus furiosus;
Saccharomyces cerevisiae; Schizosaccharomyces pombe; Candida albicans; Cryptococcus neoformans; Aspergillus niger;
Aspergillus nidulans; Aspergillus fumigatus; Aspergillus flavus; Neurospora crassa; Podospora anserina; Trichoderma reesei;
Trichoderma harzianum; Fusarium oxysporum; Fusarium graminearum; Botrytis cinerea; Magnaporthe oryzae; Pyricularia oryzae;
Ustilago maydis; Puccinia graminis; Puccinia striiformis; Blumeria graminis; Erysiphe necator; Verticillium dahliae;
Alternaria alternata; Colletotrichum gloeosporioides; Colletotrichum higginsianum; Sclerotinia sclerotiorum; Rhizoctonia solani;
Zymoseptoria tritici; Cladosporium fulvum; Leptosphaeria maculans; Penicillium chrysogenum; Penicillium expansum;
Rhizophagus irregularis; Laccaria bicolor; Coprinopsis cinerea; Schizophyllum commune; Phytophthora infestans; Phytophthora sojae;
Phytophthora ramorum; Phytophthora capsici; Phytophthora cinnamomi; Hyaloperonospora arabidopsidis; Pythium ultimum;
Plasmopara viticola; Bremia lactucae;
Homo sapiens; Mus musculus; Rattus norvegicus; Danio rerio; Xenopus laevis; Xenopus tropicalis; Gallus gallus;
Drosophila melanogaster; Drosophila simulans; Drosophila pseudoobscura; Caenorhabditis elegans; Caenorhabditis briggsae;
Pristionchus pacificus; Apis mellifera; Bombyx mori; Tribolium castaneum; Anopheles gambiae; Aedes aegypti; Culex pipiens;
Nasonia vitripennis; Acyrthosiphon pisum; Myzus persicae; Bemisia tabaci; Spodoptera frugiperda; Spodoptera littoralis;
Helicoverpa armigera; Manduca sexta; Heliconius melpomene; Danaus plexippus; Tetranychus urticae; Meloidogyne incognita;
Meloidogyne hapla; Heterodera glycines; Globodera rostochiensis; Bursaphelenchus xylophilus; Nematostella vectensis;
Hydra vulgaris; Schmidtea mediterranea; Ciona intestinalis; Strongylocentrotus purpuratus; Oryzias latipes; Gasterosteus aculeatus;
Oncorhynchus mykiss; Salmo salar; Bos taurus; Sus scrofa; Ovis aries; Capra hircus; Equus caballus; Canis familiaris; Canis lupus;
Felis catus; Macaca mulatta; Pan troglodytes; Gorilla gorilla; Pongo abelii; Callithrix jacchus; Heterocephalus glaber;
Dictyostelium discoideum; Tetrahymena thermophila; Paramecium tetraurelia; Plasmodium falciparum; Plasmodium berghei;
Toxoplasma gondii; Trypanosoma brucei; Trypanosoma cruzi; Leishmania major; Giardia lamblia; Phaeodactylum tricornutum;
Thalassiosira pseudonana; Emiliania huxleyi; Physarum polycephalum; Naegleria gruberi; Trichomonas vaginalis; Chlorella vulgaris;
Nannochloropsis gaditana; Euglena gracilis`.split(";").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);

// (words that look like a binomial in italics but are emphasis, not a species)
const NOT_GENUS = new Set(["The", "This", "That", "These", "Those", "Note", "Data", "Very", "Not", "All", "Each", "Our", "Their", "Its",
  "Here", "There", "When", "Where", "What", "Which", "While", "With", "Without", "From", "Into", "Only", "Most", "More", "Less", "Some",
  "Both", "Either", "Neither", "However", "Thus", "Hence", "Therefore", "Also", "Even", "Such", "Many", "Much", "Few", "Other"]);
const NOT_EPITHET = new Set(["is", "was", "has", "his", "this", "thus", "plus", "minus", "versus", "via", "us", "bonus", "focus", "status",
  "census", "consensus", "corpus", "campus", "analysis", "analyses", "basis", "thesis", "hypothesis", "synthesis", "data", "area",
  "idea", "media", "criteria", "formula", "extra", "camera", "era", "agenda", "alpha", "beta", "gamma", "delta", "sigma", "omega",
  "et", "al", "and", "the", "of", "in", "on", "at", "to", "for", "or", "not", "no", "an", "as", "ii", "iii", "vs", "per", "se", "vitro",
  "vivo", "situ", "silico", "planta", "novo", "priori", "hoc", "facto"]);
const LATINISH = /(?:a|ae|i|ii|us|um|is|es|on|ensis|ens|ans|ix|ex|ys|or|ar|e|o)$/;

// The lists as the matching uses them
export function makeLists({ species = [], learned = [], genes = [] } = {}) {
  const binomials = new Set(), short = new Set(), genera = new Set(), knownGenera = new Set();
  for (const name of [...SPECIES, ...species, ...learned]) {
    const parts = String(name).trim().split(/\s+/);
    if (parts.length >= 2 && /^[A-Z][a-z]+$/.test(parts[0]) && /^[a-z][a-z-]+$/.test(parts[1])) {
      binomials.add(`${parts[0]} ${parts[1]}`);
      short.add(`${parts[0][0]}. ${parts[1]}`);
      knownGenera.add(parts[0]);
    } else if (parts.length === 1 && /^[A-Z][a-z]{2,}$/.test(parts[0])) genera.add(parts[0]);
  }
  return { binomials, short, genera, knownGenera, genes: new Set(genes.map((g) => String(g).trim()).filter(Boolean)) };
}

const SP = "[ \\u00A0]";
const BIN_RE = new RegExp(`(?<![\\p{L}\\p{N}_-])([A-Z][a-z]+)${SP}([a-z][a-z-]+)(?![\\p{L}\\p{N}_])`, "gu");
const SHORT_RE = new RegExp(`(?<![\\p{L}\\p{N}_.-])([A-Z])\\.${SP}?([a-z][a-z-]+)(?![\\p{L}\\p{N}_])`, "gu");
const WORD_RE = /(?<![\p{L}\p{N}_-])[\p{L}\p{N}][\p{L}\p{N}_-]*(?![\p{L}\p{N}_])/gu;
const allItalic = (italic, a, b) => { for (let i = a; i < b; i++) if (!italic[i]) return false; return b > a; };

// 1. A block's names not in italics: [{start, end}]
export function findNames(s, italic, lists) {
  const out = [];
  const take = (a, b) => { if (!allItalic(italic, a, b)) out.push({ start: a, end: b }); };
  for (const m of s.matchAll(BIN_RE)) if (lists.binomials.has(`${m[1]} ${m[2]}`)) take(m.index, m.index + m[0].length);
  for (const m of s.matchAll(SHORT_RE)) if (lists.short.has(`${m[1]}. ${m[2]}`)) take(m.index, m.index + m[0].length);
  if (lists.genera.size || lists.genes.size) for (const m of s.matchAll(WORD_RE)) if (lists.genera.has(m[0]) || lists.genes.has(m[0])) take(m.index, m.index + m[0].length);
  out.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  for (const o of out) if (!kept.length || o.start >= kept[kept.length - 1].end) kept.push(o);
  return kept;
}

// Every name not in italics in the document (or between from and to): [{from, to, text}]
export function planItalics(doc, lists, { from = 0, to = doc.content.size } = {}) {
  const out = [];
  doc.nodesBetween(from, to, (n, pos) => {
    if (!n.isTextblock) return true;
    const { s, italic } = blockText(n);
    for (const f of findNames(s, italic, lists)) {
      const a = pos + 1 + f.start, b = pos + 1 + f.end;
      if (b > from && a < to) out.push({ from: a, to: b, text: s.slice(f.start, f.end) });
    }
    return false;
  });
  return out;
}

export function applyItalics(state, fixes) {
  if (!fixes.length) return null;
  const tr = state.tr;
  for (const f of fixes) tr.addMark(f.from, f.to, M.em.create());
  if (!tr.docChanged) return null;
  typeOnAsBefore(state, tr);
  tr.setMeta(ITALICIZED, fixes.map((f) => f.to));
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return tr;
}

// 2. Learned: binomials you've put in italics (a known genus, or one in italics twice; not a pair of
// English words), and genera you've put in italics alone that a known binomial has; and the
// binomials your references' titles italicize ("<i>Betula pendula</i>")
const plausible = (g, e) => !NOT_GENUS.has(g) && !NOT_EPITHET.has(e) && g.length >= 3 && e.length >= 3;

export function learnFrom(doc, lists, refs = []) {
  const counts = new Map(), alone = new Set();
  doc.descendants((n) => {
    if (!n.isTextblock) return true;
    const { s, italic } = blockText(n);
    let i = 0;
    while (i < s.length) {
      if (!italic[i]) { i++; continue; }
      let j = i;
      while (j < s.length && italic[j]) j++;
      const run = s.slice(i, j).replace(/ /g, " ").trim().replace(/[.,;:)\]]+$/, "");
      const m = /^([A-Z][a-z]+) ([a-z][a-z-]+)(?: (?:subsp|var|f)\. [a-z-]+)?$/.exec(run);
      if (m && plausible(m[1], m[2])) counts.set(`${m[1]} ${m[2]}`, (counts.get(`${m[1]} ${m[2]}`) || 0) + 1);
      else if (/^[A-Z][a-z]{2,}$/.test(run)) alone.add(run);
      i = j;
    }
    return false;
  });
  const found = new Set();
  for (const [name, k] of counts) {
    const [g, e] = name.split(" ");
    if (lists.binomials.has(name)) continue;
    if (lists.knownGenera.has(g) || (k >= 2 && LATINISH.test(e))) found.add(name);
  }
  const genera = new Set([...lists.knownGenera, ...[...found].map((x) => x.split(" ")[0])]);
  for (const g of alone) if (genera.has(g) && !lists.genera.has(g)) found.add(g);
  for (const r of refs) {
    for (const m of String((r && r.title) || "").matchAll(/<i>([^<]+)<\/i>/g)) {
      const b = /^([A-Z][a-z]+) ([a-z][a-z-]+)$/.exec(m[1].trim());
      if (b && plausible(b[1], b[2]) && !lists.binomials.has(`${b[1]} ${b[2]}`)) found.add(`${b[1]} ${b[2]}`);
    }
  }
  return [...found].sort();
}

// 3. As you type and paste
export const italicsKey = new PluginKey("italics");
const ITALICIZED = "italicized";   // (where the names a change put in italics end)

export function italicsPlugin(opts) {
  return new Plugin({
    key: italicsKey,
    state: {
      init: () => ({ undoable: null, pasted: null, ends: [] }),
      apply(tr, prev, oldState, newState) {
        let { undoable, pasted, ends } = prev;
        if (tr.docChanged && ends.length) ends = ends.map((e) => tr.mapping.mapResult(e, -1)).filter((r) => !r.deleted).map((r) => r.pos);
        if (tr.getMeta(ITALICIZED)) ends = [...ends, ...tr.getMeta(ITALICIZED)].slice(-300);
        if (pasted && tr.docChanged) pasted = { from: tr.mapping.map(pasted.from, -1), to: tr.mapping.map(pasted.to, 1) };
        const meta = tr.getMeta(italicsKey);
        if (meta) return { undoable, pasted, ends, ...meta };
        undoable = straightAfter(undoable, tr);
        if ((tr.getMeta("paste") || tr.getMeta("uiEvent") === "drop") && tr.docChanged) pasted = { from: tr.mapping.map(oldState.selection.from, -1), to: newState.selection.to };
        return { undoable, pasted, ends };
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        // (a name is done when what follows it is typed: a space or punctuation)
        if (!opts.on() || from !== to || text.length !== 1 || !/[\s.,;:!?)\]}"'’”]/.test(text)) return false;
        const $p = view.state.doc.resolve(from);
        if (!$p.parent.inlineContent) return false;
        queueMicrotask(() => {
          const plain = plainAfter(view.state, view.state.selection.from, italicsKey.getState(view.state).ends);
          if (plain) view.dispatch(plain);
          const st = view.state;
          const at = st.selection.from;
          const $a = st.doc.resolve(at);
          if (!$a.parent.inlineContent) return;
          const start = $a.start();
          const { s, italic } = blockText($a.parent);
          const upTo = at - start - 1;   // (the name ends before what was just typed)
          if (upTo <= 0) return;
          const fixes = findNames(s.slice(0, upTo), italic.slice(0, upTo), opts.lists())
            .filter((f) => f.end === upTo).map((f) => ({ from: start + f.start, to: start + f.end }));
          const tr = applyItalics(st, fixes);
          if (!tr) return;
          tr.setMeta(italicsKey, { undoable: { at: tr.selection.from } });
          view.dispatch(tr);
        });
        return false;
      },
    },
    view() {
      let timer = null, seen = null;
      return {
        update(view) {
          const st = italicsKey.getState(view.state);
          if (!st.pasted || st.pasted === seen) return;
          seen = st.pasted;
          clearTimeout(timer);
          timer = setTimeout(() => {
            const cur = italicsKey.getState(view.state).pasted;
            if (!cur) return;
            const tr = (opts.on() ? applyItalics(view.state, planItalics(view.state.doc, opts.lists(), cur)) : null) || view.state.tr;
            tr.setMeta(italicsKey, { pasted: null, undoable: null });
            view.dispatch(tr);
          }, 500);
        },
        destroy() { clearTimeout(timer); },
      };
    },
  });
}

// Backspace straight after a name was put in italics: back as typed
export function undoItalics(state, dispatch) {
  const st = italicsKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  return undo(state, dispatch);
}
