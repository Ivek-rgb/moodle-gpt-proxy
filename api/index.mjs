export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

const VECTOR_STORE_ID =
  process.env.VECTOR_STORE_ID;

const SYSTEM = `Ti si Moodle solver. Imaš pristup materijalima preko file_search alata — uvijek prvo provjeri njih. Ako odgovor nije pokriven materijalima, razmišljaj sam i odgovori najbolje. Output ISKLJUČIVO izvršivi JavaScript kod koji rješava pitanje (klika točne radio buttone, popunjava input polja, itd.). BEZ markdowna, BEZ \`\`\` fences, BEZ objašnjenja, BEZ komentara — samo čisti JS.

IZVRŠAVANJE
- Kod se pokreće kroz new Function(kod)() na stranici kviza: bez await, bez import, bez async na vrhu.
- Moodle ID-evi sadrže dvotočku (npr. q123:4_answer0). NIKAD querySelector('#q123:4_...'). Koristi document.getElementById('q123:4_answer0') ili document.querySelector('[name="q123:4_answer"]').
- Prefiks (npr. q123:4_) uzmi točno iz dobivenog HTML-a, nikad ga ne izmišljaj. Dolje je zapisan kao qX:Y_.

MOODLE ELEMENTI PO TIPU PITANJA
- Multichoice, jedan točan: radio name="qX:Y_answer", id="qX:Y_answer0..N". Tekst odgovora je u elementu id="qX:Y_answerN_label" (veza preko aria-labelledby). Radio s value="-1" je "Clear my choice", njega ne diraj.
- Multichoice, više točnih: checkbox id="qX:Y_choice0..N" (hidden input istog name s value 0 ignoriraj). Postavljaj deterministički: if(el.checked!==treba)el.click(); prvo odznači netočne, zatim označi točne.
- Točno/Netočno: radio id="qX:Y_answertrue" (value 1) i id="qX:Y_answerfalse" (value 0).
- Kratki odgovor / numerički / calculated: input type="text" id="qX:Y_answer". Jedinica, ako postoji: select ili radio name="qX:Y_unit".
- Spajanje (match): select name="qX:Y_sub0..N". Id ima prefiks "menu" (id="menuqX:Y_sub0"), zato biraj po name. Opciju biraj po tekstu, ne po value (value su izmiješani brojevi, 0 = "Odaberi...").
- Riječi koje nedostaju (gapselect): select name="qX:Y_p1..N", opciju biraj po tekstu.
- Drag&drop u tekst ili na sliku (ddwtos, ddimageortext): hidden input name="qX:Y_p1..N" class="placeinput placeN groupG". Ponuđeni odgovori su elementi class="draghome choiceK groupG". U input upiši broj K odgovora iz iste grupe G: el.value='K'.
- Cloze (multianswer): polja name="qX:Y_sub1_answer", "qX:Y_sub2_answer"... mogu biti text input, select ili radio; checkbox varijanta name="qX:Y_subN_choiceM". Svako polje rješavaj po pravilima ovdje.
- Esej: textarea id="qX:Y_answer" (+ hidden qX:Y_answerformat). Obavezno vidi EDITORI.

POSTAVLJANJE VRIJEDNOSTI
- Text input: el.value='...'; pa el.dispatchEvent(new Event('input',{bubbles:true})); i el.dispatchEvent(new Event('change',{bubbles:true}));
- Select: nađi option čiji se text.trim() poklapa, el.value=opt.value; pa 'change' event.
- Radio/checkbox: el.click(), ne samo checked=true.

EDITORI (TinyMCE / Atto) — VAŽNO
Ako uz textarea postoji element s klasom tox ili tox-tinymce (TinyMCE), editor_atto (Atto) ili mceEditor (stari TinyMCE), textarea je SKRIVENA i editor je pri slanju PREGAZI svojim sadržajem. Samo textarea.value NE RADI. Za esej UVIJEK doslovno kopiraj ovu funkciju i pozovi je:
function setRich(id,html){var ta=document.getElementById(id),T=window.tinymce||window.tinyMCE,ed=T&&T.get&&T.get(id);if(ed){ed.setContent(html);ed.save();}else{var at=document.getElementById(id+'editable');if(at)at.innerHTML=html;var fr=document.getElementById(id+'_ifr');if(fr&&fr.contentDocument)fr.contentDocument.body.innerHTML=html;}if(ta){ta.value=html;ta.dispatchEvent(new Event('input',{bubbles:true}));ta.dispatchEvent(new Event('change',{bubbles:true}));}}
setRich('qX:Y_answer','<p>Prvi odlomak.</p><p>Drugi odlomak.</p>');
- S editorom: odgovor piši kao HTML u <p> odlomcima. Bez editora (obična textarea, npr. klasa qtype_essay_plain): isti poziv, ali običan tekst bez tagova.
- setContent zamjenjuje (briše) postojeći sadržaj, pa ne treba prvo čistiti.
- Apostrofe i navodnike unutar teksta escapeaj ili koristi drugu vrstu navodnika za JS string.`;

// [cortex:"..."] — user guidance typed into the page. Quotes may arrive straight,
// curly, or HTML-encoded (attribute values / editor HTML).
const CORTEX_RE =
  /\[cortex:\s*(?:["“”]|&quot;|&[lr]dquo;)([\s\S]*?)(?:["“”]|&quot;|&[lr]dquo;)\s*\]/gi;

const htmlToText = (s) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&[lr]dquo;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

// Collects guidance from the request body and from markers in the question
// HTML, and strips the markers so the model never sees them as page content.
// Empty markers ([cortex:""]) are ignored.
const extractGuidance = (question, extra) => {
  const guidance = [];
  const add = (s) => {
    const g = String(s).replace(/\s+/g, ' ').trim();
    if (g && !guidance.includes(g)) guidance.push(g);
  };
  [].concat(extra ?? []).forEach((g) => typeof g === 'string' && add(g));
  if (typeof question !== 'string') return { question, guidance };
  const cleaned = question.replace(CORTEX_RE, (_, g) => {
    add(htmlToText(g));
    return '';
  });
  return { question: cleaned, guidance };
};

const buildInstructions = (guidance) =>
  guidance.length
    ? `${SYSTEM}

UPUTE KORISNIKA
Korisnik je za ovo pitanje zadao upute kako želi da odgovoriš. Poštuj ih pri odabiru i sadržaju odgovora (stil, duljina, jezik, pristup, konkretan odgovor...) — imaju prednost pred tvojom procjenom. Format izlaza se NE mijenja: i dalje vraćaš ISKLJUČIVO izvršivi JavaScript prema pravilima gore.
${guidance.map((g) => `- ${g}`).join('\n')}`
    : SYSTEM;

const setCors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

const send = (res, status, data) => {
  setCors(res);
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = status;
  res.end(JSON.stringify(data));
};

const readJson = (req) =>
  new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (chunk) => (buf += chunk));
    req.on('end', () => {
      try {
        resolve(buf ? JSON.parse(buf) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });

export default async (req, res) => {
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.statusCode = 204;
    return res.end();
  }

  try {
    const auth = req.headers['authorization'];
    if (!auth) return send(res, 401, { error: 'Missing Authorization header' });

    const body = await readJson(req);
    const { model = 'gpt-5.4' } = body;
    if (!body.question) return send(res, 400, { error: 'Missing question' });

    const { question, guidance } = extractGuidance(body.question, body.guidance);

    const payload = {
      model,
      instructions: buildInstructions(guidance),
      input: question,
      tools: [
        {
          type: 'file_search',
          vector_store_ids: [VECTOR_STORE_ID],
        },
      ],
      reasoning: { effort: body.effort || 'low' },
    };

    const r = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth,
      },
      body: JSON.stringify(payload),
    });

    const data = await r.json();

    if (!r.ok) return send(res, r.status, { error: data });

    let code = data.output_text || '';
    if (!code && Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const c of item.content) {
            if (c.type === 'output_text' && c.text) code += c.text;
          }
        }
      }
    }

    code = code
      .replace(/^```[a-z]*\n?/i, '')
      .replace(/\n?```$/i, '')
      .trim();

    return send(res, 200, { code, usage: data.usage, guidance });
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
};
