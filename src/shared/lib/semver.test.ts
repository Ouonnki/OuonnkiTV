import { describe, expect, it } from 'vitest'
import { compareSemver, parseSemver } from './semver'

describe('compareSemver', () => {
  it.each([
    ['2.1.0', '2.0.5', 1],
    ['2.0.5', '2.1.0', -1],
    ['2.1.0', '2.1.0', 0],
    ['10.0.0', '9.9.9', 1],
    ['2.1.10', '2.1.9', 1],
    ['3.0.0', '2.99.99', 1],
    ['2.1.0', '2.1', 0],
    ['v2.1.0', '2.0.5', 0],
    ['', '2.0.5', 0],
    ['2.0.5', 'invalid', 0],
  ])('compareSemver(%j, %j) -> %s', (a, b, expected) => {
    expect(compareSemver(a, b)).toBe(expected)
  })
})

describe('parseSemver', () => {
  it('解析 x.y.z 为数字元组', () => {
    expect(parseSemver('2.1.0')).toEqual([2, 1, 0])
  })

  it('容忍首尾空白', () => {
    expect(parseSemver(' 2.1.0 ')).toEqual([2, 1, 0])
  })

  it.each(['2.1', 'v2.1.0', '2.1.0-beta', '', 'a.b.c'])('非法输入 %j 返回 null', input => {
    expect(parseSemver(input)).toBeNull()
  })
})
