import { useEffect, useState } from 'react'
import { dataTask } from '../workers/client'
import type { DateDisplayLookup } from '../domain/spreadsheet'

export function useDateDisplay(bytes: Uint8Array | undefined, name: string, sheet: string) {
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; sheet: string; lookup: DateDisplayLookup }>()
  useEffect(() => {
    if (!bytes || !/\.xlsx?$/i.test(name)) return
    const controller = new AbortController()
    void dataTask('dates', { bytes, name, sheet }, controller.signal).then(dates => {
      if (!dates || controller.signal.aborted) return
      const lookup: DateDisplayLookup = (row, column, cell) => {
        const display = dates.get(column)?.get(row)
        return display && display.value === cell ? display.text : undefined
      }
      setResult({ bytes, name, sheet, lookup })
    }, () => { /* Formatting is optional; original numeric rows remain usable. */ })
    return () => controller.abort()
  }, [bytes, name, sheet])
  return result?.bytes === bytes && result?.name === name && result?.sheet === sheet ? result.lookup : undefined
}
