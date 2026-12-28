import { describe, expect, it } from 'vitest'
import { contributionLabels } from './scoreContributions'

describe('contributionLabels', () => {
  it('shows the largest measured contributions in points', () => {
    const ward = {
      drivers: ['Area deprivation', 'Crime rate', 'No central heating'],
      score_contributions: [
        { component: 'Area deprivation', points: 18.75 },
        { component: 'Crime rate', points: 9 },
        { component: 'No central heating', points: 4.2 },
        { component: 'Housing overcrowding', points: 0.1 },
      ],
    }
    expect(contributionLabels(ward)).toEqual([
      'Area deprivation 18.8 points', 'Crime rate 9.0 points', 'No central heating 4.2 points',
    ])
  })

  it('falls back to driver names when contributions are missing or malformed', () => {
    expect(contributionLabels({ drivers: ['Sample'] })).toEqual(['Sample'])
    expect(contributionLabels({ drivers: ['Sample'], score_contributions: [{ component: 'A', points: 0 }] })).toEqual(['Sample'])
    expect(contributionLabels({ drivers: ['Sample'], score_contributions: [{ component: 'A', points: 'x' }] })).toEqual(['Sample'])
    expect(contributionLabels({ drivers: 'Sample', score_contributions: [] })).toEqual([])
    expect(contributionLabels(null)).toEqual([])
  })
})
