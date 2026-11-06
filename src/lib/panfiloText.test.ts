import { describe, expect, it } from 'vitest';
import {
  INTERVIEW_BLOCK_MARKERS,
  displayAssistantText,
  finalizeAssistantText,
  formatPromptNow,
  hideUnfinishedMarkers,
  stripInternalContext,
  trimToLastCompleteSentence,
} from './panfiloText';

const ECHO = "[Current date and time (user's local time): 2026-10-03T17:35:02.896Z (timezone: Europe/Lisbon)]";

describe('stripInternalContext — the date line models echoed back', () => {
  it('removes it wherever it appears, keeping the words around it apart', () => {
    expect(stripInternalContext(`Qual é o teu país?\n${ECHO}`)).toBe('Qual é o teu país?');
    expect(stripInternalContext(`Ótimo, Angola. ${ECHO} Para onde queres ir?`)).toBe('Ótimo, Angola. Para onde queres ir?');
    expect(stripInternalContext(`${ECHO}\n\n\n\nOlá`)).toBe('Olá');
    expect(stripInternalContext('[Data e hora atuais: domingo, 02:28]')).toBe('');
  });

  it('leaves the platform markers and ordinary brackets alone', () => {
    const text = 'Escolhe [Empregos](/jobs). [FIELD_SET]{"field":"nationality","value":"Angola"}[/FIELD_SET]';
    expect(stripInternalContext(text)).toBe(text);
  });
});

describe('hideUnfinishedMarkers — painting an answer that is still streaming', () => {
  it('hides a data marker whose closing tag has not arrived, and a tag cut at the end', () => {
    expect(hideUnfinishedMarkers('Regista já. [FIELD_SET]{"field":"years_of_exp')).toBe('Regista já.');
    expect(hideUnfinishedMarkers('Vou pedir [FIELD_REQ')).toBe('Vou pedir');
    expect(hideUnfinishedMarkers('Percebes? [YESNO_CHECK][/YESNO_')).toBe('Percebes? [YESNO_CHECK]');
    expect(hideUnfinishedMarkers('Plano:\n[FINAL_PLAN]Passo 1')).toBe('Plano:\nPasso 1');
  });

  it('keeps complete markers for the page’s extractors', () => {
    const done = 'Ok. [FIELD_SET]{"field":"nationality","value":"Angola"}[/FIELD_SET]';
    expect(hideUnfinishedMarkers(done)).toBe(done);
    expect(hideUnfinishedMarkers('[FINAL_PLAN]Passo 1[/FINAL_PLAN]')).toBe('[FINAL_PLAN]Passo 1[/FINAL_PLAN]');
  });

  it('handles the interview coaching block the same way when asked to', () => {
    const streaming = 'Pode repetir?\n[CORRECT_ANSWER]\n**Como você deveria';
    expect(hideUnfinishedMarkers(streaming, INTERVIEW_BLOCK_MARKERS)).toBe('Pode repetir?');
    expect(displayAssistantText(`${streaming}`, INTERVIEW_BLOCK_MARKERS)).toBe('Pode repetir?');
  });
});

describe('trimToLastCompleteSentence — an answer that ran out of room', () => {
  it('cuts back to the end of the last complete sentence', () => {
    expect(trimToLastCompleteSentence('Sem oferta, há boas vias. A mais comum é procurar um')).toBe('Sem oferta, há boas vias.');
    expect(trimToLastCompleteSentence('Tens duas opções! Qual preferes? A primeira é')).toBe('Tens duas opções! Qual preferes?');
  });

  it('never ends on a list number, an unclosed bold or a half-written marker', () => {
    expect(trimToLastCompleteSentence('Há três vias:\n\n1. Visto de trabalho (contrato')).toBe('Há três vias:');
    expect(trimToLastCompleteSentence('Para trabalhar, a via principal é o visto. **Perg')).toBe('Para trabalhar, a via principal é o visto.');
    expect(trimToLastCompleteSentence('Feito. [DOCUMENT_REQUEST][{"title":"Passa')).toBe('Feito.');
  });

  it('returns nothing when no sentence was completed', () => {
    expect(trimToLastCompleteSentence('Sem oferta agora, a via mais comum é procurar um')).toBe('');
  });
});

describe('finalizeAssistantText — what is stored and shown', () => {
  it('only trims when the provider says the answer ran out of room', () => {
    expect(finalizeAssistantText('Olá. Tudo bem', 'stop')).toBe('Olá. Tudo bem');
    expect(finalizeAssistantText('Olá. Tudo bem', 'length')).toBe('Olá.');
    expect(finalizeAssistantText(`Olá.${ECHO}`, null)).toBe('Olá.');
  });
});

describe('formatPromptNow', () => {
  it('writes the date in the conversation language and the user’s time zone', () => {
    // The joining words vary with the ICU version ("…, 02:28" or "… às 02:28"); the parts do not.
    const pt = formatPromptNow('2026-10-05T01:28:00.000Z', 'Europe/Lisbon', 'pt');
    for (const part of ['segunda-feira', '5 de outubro de 2026', '02:28', '(Europe/Lisbon)']) expect(pt).toContain(part);
    expect(formatPromptNow('2026-10-05T01:28:00.000Z', 'America/Sao_Paulo', 'en')).toContain('(America/Sao_Paulo)');
  });

  it('writes it in Kiswahili for HIMMIH Business readers who chose Kiswahili', () => {
    const sw = formatPromptNow('2026-10-05T01:28:00.000Z', 'Africa/Dar_es_Salaam', 'sw');
    for (const part of ['Jumatatu', '5 Oktoba 2026', '04:28', '(Africa/Dar_es_Salaam)']) expect(sw).toContain(part);
  });

  it('falls back to UTC for an invalid time zone and to "now" for an invalid date', () => {
    expect(formatPromptNow('2026-10-05T01:28:00.000Z', 'Not/AZone', 'pt')).toMatch(/\(UTC\)$/);
    expect(formatPromptNow('not a date', null, 'pt')).toMatch(/\(UTC\)$/);
  });
});
