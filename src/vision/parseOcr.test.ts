/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractCollectorNumber, extractName, parseOcrText, recoverGluedCollectorNumber } from './parseOcr';

describe('extractCollectorNumber', () => {
  it('reads standard collector numbers', () => {
    assert.equal(extractCollectorNumber('4/102'), '4/102');
    assert.equal(extractCollectorNumber('199/165'), '199/165');
    assert.equal(extractCollectorNumber('025/165'), '025/165');
    assert.equal(extractCollectorNumber('4 / 102'), '4/102');
    assert.equal(extractCollectorNumber('No. 025/165'), '025/165');
  });

  it('reads secret rares and subset gallery numbers', () => {
    assert.equal(extractCollectorNumber('215/203'), '215/203');
    assert.equal(extractCollectorNumber('TG01/TG30'), 'TG01/TG30');
    assert.equal(extractCollectorNumber('GG05/GG70'), 'GG05/GG70');
    assert.equal(extractCollectorNumber('SV01/SV122'), 'SV01/SV122');
    assert.equal(extractCollectorNumber('RC12/RC32'), 'RC12/RC32');
  });

  it('reads promo and set codes', () => {
    assert.equal(extractCollectorNumber('SH1'), 'SH1');
    assert.equal(extractCollectorNumber('SWSH039'), 'SWSH039');
    assert.equal(extractCollectorNumber('SM210'), 'SM210');
    assert.equal(extractCollectorNumber('XY123'), 'XY123');
    assert.equal(extractCollectorNumber('BW01'), 'BW01');
    assert.equal(extractCollectorNumber('SVP 001'), 'SVP001');
    assert.equal(extractCollectorNumber('PR-SW'), 'PR-SW');
    assert.equal(extractCollectorNumber('HGSS01'), 'HGSS01');
    assert.equal(extractCollectorNumber('DP12'), 'DP12');
  });

  it('parses collector numbers across 20+ years of Pokémon TCG eras', () => {
    assert.equal(extractCollectorNumber('4/102'), '4/102');
    assert.equal(extractCollectorNumber('4/62'), '4/62');
    assert.equal(extractCollectorNumber('15/62'), '15/62');
    assert.equal(extractCollectorNumber('100/109'), '100/109');
    assert.equal(extractCollectorNumber('107/107'), '107/107');
    assert.equal(extractCollectorNumber('H1/H32'), 'H1/H32');
    assert.equal(extractCollectorNumber('121/130'), '121/130');
    assert.equal(extractCollectorNumber('SH1'), 'SH1');
    assert.equal(extractCollectorNumber('95/102'), '95/102');
    assert.equal(extractCollectorNumber('ONE'), 'ONE');
    assert.equal(extractCollectorNumber('TWO'), 'TWO');
    assert.equal(extractCollectorNumber('THREE'), 'THREE');
    assert.equal(extractCollectorNumber('FOUR'), 'FOUR');
    assert.equal(extractCollectorNumber('ALPH'), 'ALPH');
    assert.equal(extractCollectorNumber('SL1'), 'SL1');
    assert.equal(extractCollectorNumber('114/114'), '114/114');
    assert.equal(extractCollectorNumber('RC1/RC25'), 'RC1/RC25');
    assert.equal(extractCollectorNumber('108/108'), '108/108');
    assert.equal(extractCollectorNumber('RC12'), 'RC12');
    assert.equal(extractCollectorNumber('RC12/RC32'), 'RC12/RC32');
    assert.equal(extractCollectorNumber('239/236'), '239/236');
    assert.equal(extractCollectorNumber('SV01'), 'SV01');
    assert.equal(extractCollectorNumber('SV01/SV122'), 'SV01/SV122');
    assert.equal(extractCollectorNumber('215/203'), '215/203');
    assert.equal(extractCollectorNumber('TG01'), 'TG01');
    assert.equal(extractCollectorNumber('TG01/TG30'), 'TG01/TG30');
    assert.equal(extractCollectorNumber('GG05'), 'GG05');
    assert.equal(extractCollectorNumber('GG05/GG70'), 'GG05/GG70');
    assert.equal(extractCollectorNumber('199/165'), '199/165');
    assert.equal(extractCollectorNumber('238/091'), '238/091');
    assert.equal(extractCollectorNumber('161/131'), '161/131');
  });

  it('normalizes OCR slips in numeric segments without breaking prefixes', () => {
    assert.equal(extractCollectorNumber('4/1O2'), '4/102');
    assert.equal(extractCollectorNumber('l99/165'), '199/165');
    assert.equal(extractCollectorNumber('O25/165'), '025/165');
    assert.equal(extractCollectorNumber('TGOl/TG3O'), 'TG01/TG30');
    assert.equal(extractCollectorNumber('GG O5/GG7O'), 'GG05/GG70');
    assert.equal(extractCollectorNumber('SWSH O39'), 'SWSH039');
    assert.equal(extractCollectorNumber('SVP OO1'), 'SVP001');
    assert.equal(extractCollectorNumber('SM2I0'), 'SM210');
    assert.equal(extractCollectorNumber('XY12B'), 'XY128');
    assert.notEqual(extractCollectorNumber('TG01/TG30'), 'T601/T630');
    assert.equal(extractCollectorNumber('SWSH039')?.startsWith('SWSH'), true);
    assert.equal(extractCollectorNumber('SM210')?.startsWith('SM'), true);
    assert.equal(extractCollectorNumber('4/02'), '4/62');
    assert.equal(extractCollectorNumber('4/6Z'), '4/62');
    assert.equal(extractCollectorNumber('8/B2'), '8/82');
    assert.equal(extractCollectorNumber('15/S2'), '15/52');
    assert.equal(extractCollectorNumber('1/I02'), '1/102');
    assert.equal(extractCollectorNumber('4/1O2'), '4/102');
    assert.equal(extractCollectorNumber('6/0'), '6/6');
    assert.equal(extractCollectorNumber('TG01/TG30')?.startsWith('TG'), true);
    assert.equal(extractCollectorNumber('SVP OO1'), 'SVP001');
  });

  it('recovers glued collector numbers when OCR drops the slash', () => {
    assert.equal(recoverGluedCollectorNumber('4102'), '4/102');
    assert.equal(recoverGluedCollectorNumber('58102'), '58/102');
    assert.equal(recoverGluedCollectorNumber('199165'), '199/165');
  });

  it('extracts numbers from noisy OCR lines', () => {
    assert.equal(extractCollectorNumber('Illus. 5ban Graphics  4/102  ©1999'), '4/102');
    assert.equal(extractCollectorNumber('weakness  199 / 165  retreat'), '199/165');
    assert.equal(extractCollectorNumber('TG01 / TG30 Trainer Gallery'), 'TG01/TG30');
  });
});

describe('parseOcrText', () => {
  it('combines title, HP, and collector number fields', () => {
    const parsed = parseOcrText({
      titleText: 'Charizard HP 120',
      hpText: 'HP 120',
      numberText: '4/102',
      confidence: 88,
    });
    assert.equal(parsed.name, 'Charizard');
    assert.equal(parsed.hp, '120');
    assert.equal(parsed.collectorNumber, '4/102');
  });

  it('keeps VMAX suffixes in names', () => {
    assert.equal(extractName('Umbreon VMAX'), 'Umbreon VMAX');
  });
});
