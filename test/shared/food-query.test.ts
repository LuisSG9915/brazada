import { it, expect } from 'vitest';
import { foodTokens, fold } from '../../src/shared/food-query';

it('ignora cantidad y conserva palabra y singular', () => {
  expect(foodTokens('2 tacos de bistec')).toEqual([['tacos', 'taco'], ['bistec']]);
});
it('ignora medidas y artículos', () => {
  expect(foodTokens('un plato de pozole')).toEqual([['pozole']]);
});
it('singular de -les, -s y palabras cortas', () => {
  expect(foodTokens('tamales')).toEqual([['tamales', 'tamal']]);
  expect(foodTokens('sopes')).toEqual([['sopes', 'sope']]);
  expect(foodTokens('mes')).toEqual([['mes']]);
});
it('si todo se ignora, usa el texto original', () => {
  expect(foodTokens('taza')).toEqual([['taza']]);
  expect(foodTokens('2')).toEqual([['2']]);
  expect(foodTokens('una taza de')).toEqual([['una'], ['taza'], ['de']]);
});
it('las palabras ignoradas se comparan sin acentos; el token conserva el texto', () => {
  expect(foodTokens('una porción de jamón')).toEqual([['jamón']]);
  expect(foodTokens('2 órdenes de tacos')).toEqual([['tacos', 'taco']]);
});
it('un número solo se ignora si es la primera palabra', () => {
  expect(foodTokens('coca 600')).toEqual([['coca'], ['600']]);
});
it('sin letras ni números no hay tokens', () => {
  expect(foodTokens('" *')).toEqual([]);
});
it('descarta todos los números iniciales', () => {
  expect(foodTokens('1/2 taza de arroz')).toEqual([['arroz']]);
  expect(foodTokens('1 1/2 tazas de arroz')).toEqual([['arroz']]);
  expect(foodTokens('un 1/2 plato de pozole')).toEqual([['pozole']]);
});
it('solo números: usa el texto original', () => {
  expect(foodTokens('2 3')).toEqual([['2'], ['3']]);
});
it('fold quita acentos y pasa a minúsculas', () => {
  expect(fold('Jamón')).toBe('jamon');
});
