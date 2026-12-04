// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { installTextInputSecurity } from './installTextInputSecurity';
import {
  AI_INLINE_DATA_MAX_CHARS,
  containsContactDetails,
  containsDisallowedTextControls,
  containsWebAddress,
  normalizeUserText,
  postgrestSearchTerm,
  sanitizeAiContents,
  sanitizeAiContentsWithReport,
  sanitizeAiSystemInstruction,
  stripContactDetails,
  TEXT_LIMITS,
} from './textSecurity';

describe('text security', () => {
  it('removes control and bidi spoofing characters while preserving line breaks', () => {
    expect(normalizeUserText('hello\u0000\u202Eworld\nnext')).toBe('helloworld\nnext');
  });

  it('flags the control and bidi characters the platform text trigger refuses', () => {
    expect(containsDisallowedTextControls('ok\u0000bad')).toBe(true);
    expect(containsDisallowedTextControls('force\u202Ertl')).toBe(true);
    expect(containsDisallowedTextControls('plain caption with emoji \u{1F600}')).toBe(false);
    // Calling twice must stay stable despite the shared /g regex.
    expect(containsDisallowedTextControls('still\u0001bad')).toBe(true);
    expect(containsDisallowedTextControls('still\u0001bad')).toBe(true);
  });

  it('caps text without splitting Unicode code points', () => {
    expect(normalizeUserText('A\u{1F600}B', 2)).toBe('A\u{1F600}');
  });

  // The same strings the database suite feeds panfilo_text_ok (supabase/tests/panfilo_negotiation.sql).
  it('finds a way to reach someone written into free text — a phone, an e-mail, an IBAN — and lets the rest through', () => {
    for (const contact of [
      'Liga-me para +351 912 345 678 depois das 18h',
      'o meu número é 912345678',
      'telefone (+351) 912-345-678',
      'IBAN PT50 0002 0123 1234 5678 9015 4 para a transferência',
      'PT50000201231234567890154',
      'escreve para ana@example.com',
      'ou Ana.Silva+hub@mail.example.pt',
    ]) {
      expect(containsContactDetails(contact), contact).toBe(true);
    }
    for (const clean of [
      'Vivo em Portugal há 3 anos com o visto D7 e ganho €80 por dia',
      'Cheguei a 15/01/2026 e o contrato acaba em 2026-12-31',
      'Rua das Flores 123, 1200-100 Lisboa',
      'Tenho 2 filhos de 10 e 12 anos; em 2024 fui para Lisboa e em 2025 voltei',
      'O processo custou 1.200 euros em 2024 e 1.350 em 2025',
      'Preciso de um advogado de imigração',
      // The database's own negatives (supabase/tests/panfilo_negotiation.sql): the two rules must agree.
      'Vivo ha 3 anos no pais com visto D7 e paguei 80 euros pela consulta anterior em 12/03/2024, agora preciso de outra.',
      'Tenho o certificado COVID19 e o visto D7 desde 2019-2024, quero renovar.',
    ]) {
      expect(containsContactDetails(clean), clean).toBe(false);
    }
    // A web address is the other rule's; the two are applied together where it matters.
    expect(containsWebAddress('vê em www.x.pt')).toBe(true);
    expect(containsContactDetails('vê em www.x.pt')).toBe(false);
  });

  it('takes every way to reach someone out of a third party\'s words, and leaves the words', () => {
    // A web address runs to the next space, its trailing comma with it.
    expect(stripContactDetails('Ana Advogada — liga +351 912 345 678, ana@example.com, https://pay.evil/x ou www.ana.pt, IBAN PT50 0002 0123 1234 5678 9015 4'))
      .toBe('Ana Advogada — liga , , ou IBAN');
    expect(stripContactDetails('Rita Traduções (desde 2019)')).toBe('Rita Traduções (desde 2019)');
    expect(stripContactDetails('Silva & Associados')).toBe('Silva & Associados');
  });

  it('takes out a phone number however it was written: no-break spaces, slashes, digits of any script', () => {
    expect(stripContactDetails('Ana 912 345 678')).toBe('Ana');
    expect(stripContactDetails('Ana 912 345 678')).toBe('Ana');
    expect(stripContactDetails('Kanzlei 0171/1234567')).toBe('Kanzlei');
    expect(stripContactDetails('Ana ９１２ ３４５ ６７８')).toBe('Ana');
    expect(stripContactDetails('Ana ٩١٢٣٤٥٦٧٨')).toBe('Ana');
    expect(stripContactDetails('Ana ⁹¹² ³⁴⁵ ⁶⁷⁸')).toBe('Ana');
    // Fewer than nine digits is a date or an amount, and stays — and a year range or a date never
    // counts toward a phone number ("D7 2025/2026" stays a visa for a school year).
    expect(stripContactDetails('Consulta 12/03/2024')).toBe('Consulta 12/03/2024');
    expect(stripContactDetails('Visto D7 2025/2026')).toBe('Visto D7 2025/2026');
    expect(stripContactDetails('Visto de estudante D4 2025/2026')).toBe('Visto de estudante D4 2025/2026');
    expect(stripContactDetails('Consulta 12/03/2024 10h')).toBe('Consulta 12/03/2024 10h');
    // A date in front of a number does not shield it.
    expect(stripContactDetails('Ana 2025/2026 912 345 678')).toBe('Ana');
    expect(stripContactDetails('Ana 12/03/2024 912 345 678')).toBe('Ana');
    // Nor does a phone number written with slashes read as a date.
    expect(stripContactDetails('Ana 06/12/34/56/78')).toBe('Ana');
    expect(stripContactDetails('Ana 91/23/45/678')).toBe('Ana');
    expect(stripContactDetails('Ana 06/12/34 56 78')).toBe('Ana');
    expect(stripContactDetails('Ana 06/11/2034/5678')).toBe('Ana');
    // A date-shaped start does not shield a number: beside its dates a run may hold only a code's digit
    // glued to the letter before it, or an hour.
    expect(stripContactDetails('Ana 06/11/2034 56')).toBe('Ana');
    expect(stripContactDetails('Ana +351 9/12/2034 56')).toBe('Ana');
    expect(stripContactDetails('Ana 2/12/2034 567')).toBe('Ana');
    expect(stripContactDetails('Ana A06 11/12/2034')).toBe('Ana A');
    expect(stripContactDetails('Ana 11 2034-2099')).toBe('Ana');
    expect(stripContactDetails('Visto D7 2025-2026')).toBe('Visto D7 2025-2026');
    expect(stripContactDetails('Visto D7 (2025/2026)')).toBe('Visto D7 (2025/2026)');
    expect(stripContactDetails('Consulta 12.03.2024 10h')).toBe('Consulta 12.03.2024 10h');
    expect(stripContactDetails('Consulta 12/03/2024 10:30')).toBe('Consulta 12/03/2024 10:30');
    expect(stripContactDetails('Bolsas 2025/2026 2026/2027')).toBe('Bolsas 2025/2026 2026/2027');
    // The ways dates and hours are written stay too: dashes, commas, "horas", a time span.
    for (const kept of ['Visto D7 2025–2026', 'Bolsas 2025/2026, 2026/2027', 'Sessão 12/03/2024, 10h',
      'Consulta 12/03/2024 10 horas', 'Sessão 12/03/2024 10:00 - 11:00']) {
      expect(stripContactDetails(kept), kept).toBe(kept);
    }
    expect(stripContactDetails('Ana 06/11/2034 56h')).toBe('Ana h');
    // The refusal rule stays the database's, rule for rule: only the taking-out is wider.
    expect(containsContactDetails('Kanzlei 0171/1234567')).toBe(false);
  });

  it('joins up what invisible characters and any separator split, before taking it out', () => {
    // Anything that is not a letter groups a phone number's digits.
    for (const name of [
      'Ana 912_345_678', 'Ana 912·345·678', 'Ana 912,345,678', 'Ana 912:345:678', 'Ana 912;345;678',
      'Ana 912–345–678', 'Ana 912‑345‑678', 'Ana 912\u034F345\u034F678', 'Ana 912\u180E345\u180E678',
      'Ana 912\u200B345\u200B678', 'Ana ０９０－１２３４－５６７８',
      'Ana 9\uFE0F\u20E31\uFE0F\u20E32\uFE0F\u20E33\uFE0F\u20E34\uFE0F\u20E35\uFE0F\u20E36\uFE0F\u20E37\uFE0F\u20E38\uFE0F\u20E3',
    ]) {
      expect(stripContactDetails(name), JSON.stringify(name)).toBe('Ana');
    }
    // An address or an e-mail with an invisible character inside goes whole.
    expect(stripContactDetails('Ana Advogada www.\u00ADvistos-portugal.pt')).toBe('Ana Advogada');
    expect(stripContactDetails('Ana ana\u200B@vistos.pt')).toBe('Ana');
    // An IBAN with any separator goes; letters and digits that only look like one stay.
    expect(stripContactDetails('Ana PT50_0002_0123_1234_5678_9015_4')).toBe('Ana');
    expect(stripContactDetails('PT50 visa test')).toBe('PT50 visa test');
  });

  it('reads letters that only stand in among digits as what they stand for, and leaves every other letter', () => {
    for (const name of ['Ana 912ˍ345ˍ678', 'Ana 912ʼ345ʼ678', 'Ana 090ー1234ー5678', 'Ana 9l2 345 678',
      'Ana +1 (212) 555-O123', 'Ana 九一二三四五六七八']) {
      expect(stripContactDetails(name), JSON.stringify(name)).toBe('Ana');
    }
    // Nothing is folded in the text itself: a letter beside a digit inside a word, or alone, stays.
    for (const kept of ['Hawaiʻi Consultoria', 'CO2 Consultoria', 'Rua O 12', 'Lote I-12', 'Escritório 1O de Maio']) {
      expect(stripContactDetails(kept), kept).toBe(kept);
    }
  });

  it('keeps a search term from adding a clause to a PostgREST filter', () => {
    // Commas, parentheses, quotes and backslashes are the filter language's structure.
    expect(postgrestSearchTerm('x%,role.eq.admin')).toBe('x% role.eq.admin');
    expect(postgrestSearchTerm('a),or(id.neq.0')).toBe('a or id.neq.0');
    expect(postgrestSearchTerm('"quoted"\\ back')).toBe('quoted back');
    expect(postgrestSearchTerm('  Ana   Ferreira‮ ')).toBe('Ana Ferreira');
    expect(postgrestSearchTerm('é'.repeat(200))).toHaveLength(80);
    expect(postgrestSearchTerm(42)).toBe('');
  });

  it('allowlists and bounds AI request structures', () => {
    const result = sanitizeAiContents([{
      role: 'user',
      parts: [
        { text: 'safe\u202E prompt' },
        { executableCode: { code: 'attack()' } },
        { fileData: { fileUri: 'http://127.0.0.1/private' } },
        { inlineData: { mimeType: 'text/html', data: 'PHNjcmlwdD4=' } },
        { inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } },
      ],
    }]);
    expect(result).toEqual([{ role: 'user', parts: [{ text: 'safe prompt' }, { inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] }]);
    expect(sanitizeAiSystemInstruction({ parts: [{ text: 'x\u202Ey' }] })).toBe('xy');
  });

  describe('attachment report (a dropped attachment must never pass as text-only)', () => {
    const image = (data: string, mimeType = 'image/jpeg') => ({ inlineData: { mimeType, data } });

    it('reports nothing dropped for valid attachments and plain prompts', () => {
      expect(sanitizeAiContentsWithReport('just text').droppedAttachments).toBe(0);
      const report = sanitizeAiContentsWithReport([{ role: 'user', parts: [{ text: 'look' }, image('aGVsbG8=')] }]);
      expect(report.droppedAttachments).toBe(0);
      expect(report.contents[0].parts).toHaveLength(2);
    });

    it('counts an attachment over the size ceiling as dropped', () => {
      const oversized = 'A'.repeat(AI_INLINE_DATA_MAX_CHARS + 4);
      const report = sanitizeAiContentsWithReport({ parts: [{ text: 'analyse this passport' }, image(oversized)] });
      expect(report.droppedAttachments).toBe(1);
      expect(report.contents).toEqual([{ role: 'user', parts: [{ text: 'analyse this passport' }] }]);
    });

    it('accepts an attachment exactly at the ceiling', () => {
      const atLimit = 'A'.repeat(AI_INLINE_DATA_MAX_CHARS);
      expect(sanitizeAiContentsWithReport({ parts: [image(atLimit)] }).droppedAttachments).toBe(0);
    });

    it('counts unreadable types, malformed base64 and remote file references as dropped', () => {
      const report = sanitizeAiContentsWithReport([{
        role: 'user',
        parts: [
          image('PHNjcmlwdD4=', 'text/html'),
          image('not base64!'),
          { inline_data: { mime_type: 'application/msword', data: 'aGVsbG8=' } },
          { fileData: { fileUri: 'https://example.test/doc.pdf' } },
        ],
      }]);
      expect(report.droppedAttachments).toBe(4);
    });

    it('counts attachments pushed out by the turn cap', () => {
      const turns = Array.from({ length: 25 }, (_, index) => ({
        role: 'user',
        parts: index === 0 ? [image('aGVsbG8=')] : [{ text: `turn ${index}` }],
      }));
      expect(sanitizeAiContentsWithReport(turns).droppedAttachments).toBe(1);
    });

    it('keeps sanitizeAiContents returning only the contents', () => {
      expect(sanitizeAiContents('hi')).toEqual(sanitizeAiContentsWithReport('hi').contents);
    });
  });

  it('gives AI system prompts the same ceiling the browser sends', () => {
    expect(TEXT_LIMITS.aiSystem).toBe(18000);
    expect(sanitizeAiSystemInstruction('x'.repeat(20000))).toHaveLength(18000);
  });

  it('protects existing and dynamically inserted text fields', async () => {
    document.body.innerHTML = '<input id="name"><textarea id="message"></textarea><input id="password" type="password">';
    const uninstall = installTextInputSecurity();
    expect((document.querySelector('#name') as HTMLInputElement).maxLength).toBe(TEXT_LIMITS.short);
    expect((document.querySelector('#message') as HTMLTextAreaElement).maxLength).toBe(TEXT_LIMITS.message);
    expect((document.querySelector('#password') as HTMLInputElement).maxLength).toBe(-1);

    const input = document.querySelector('#name') as HTMLInputElement;
    input.value = 'safe\u202Etext';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(input.value).toBe('safetext');

    const dynamic = document.createElement('textarea');
    document.body.appendChild(dynamic);
    await Promise.resolve();
    expect(dynamic.maxLength).toBe(TEXT_LIMITS.message);
    uninstall();
  });
});
