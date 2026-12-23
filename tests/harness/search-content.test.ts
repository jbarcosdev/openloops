import { searchContent } from '@harness/utils/search-content'

const search = (content: unknown, query: string) => searchContent(content, query).matches

const records = (content: unknown, query: string) => search(content, query).map(match => match.record)

describe('searchContent', () => {
    it('ignores accents and accepts any of the words', () => {
        const text = '## Cláusula 9. Sanciones\n\nLa multa por demora es de 30 USD.\n\n## Cláusula 10. Plazo\n\nEl contrato dura 2 años.'

        expect(search(text, 'clausula sanción arbitraje')[0]).toMatchObject({ section: 'Cláusula 9. Sanciones', record: expect.stringContaining('30 USD'), missing: ['arbitraje'] })
        expect(records(text, 'arbitraje tribunal')).toEqual([])
    })

    it('does not match on filler words', () => {
        const text = Array.from({ length: 20 }, (_, i) => `## Part ${i}\n\nEl plazo de la parte ${i}.`).join('\n\n')

        expect(records(text, 'resolución de controversias')).toEqual([])
        expect(records(text, 'the arbitration for this, según quién')).toEqual([])
        expect(records(text, 'de la')).toHaveLength(20)
    })

    it('finds the singular of a plural word', () => {
        expect(records('La multa del mes es alta.', 'multas')).toHaveLength(1)
        expect(records('Une pénalité de retard.', 'retards pénalités')).toHaveLength(1)
    })

    it('ignores filler words of other romance languages', () => {
        const text = Array.from({ length: 20 }, (_, i) => `## ${i}\n\n${i === 13 ? 'La penale è di 30 euro.' : 'Le parti comuni della casa del conduttore.'}`).join('\n\n')

        expect(records(text, 'il costo della penale')).toEqual(['## 13\n\nLa penale è di 30 euro.'])
    })

    it('searches languages written without spaces', () => {
        const chinese = '如果延迟交付,供应商每天支付违约金30美元。'
        const japanese = '納品が遅れた場合、業者は違約金を支払います。'

        expect(records(chinese, '违约金 赔偿')).toEqual([chinese])
        expect(records(chinese, '延迟交付的违约金是多少')).toEqual([chinese])
        expect(records(japanese, '違約金 罰金')).toEqual([japanese])
        expect(records(chinese, '保险')).toEqual([])
    })

    it('keeps the marks that change a word', () => {
        expect(records('かき', 'がき')).toEqual([])
        expect(records('पानी महंगा है', 'पानी')).toHaveLength(1)
    })

    it('finds other endings of a Cyrillic word, the written one first', () => {
        const russian = '## 1\n\nПоставщик платит неустойку.\n\n## 2\n\nЗдесь неустойка не упоминается иначе.'

        expect(records(russian, 'неустойка')[0]).toContain('## 2')
        expect(records(russian, 'неустойка')).toHaveLength(2)
        expect(records('Постачальник сплачує штраф.', 'постачальники штрафи')).toHaveLength(1)
        expect(records('Наш договор.', 'что это')).toEqual([])
        expect(records('Всё включено.', 'все')).toHaveLength(1)
    })

    it('searches an identifier as a whole', () => {
        const orders = Array.from({ length: 40 }, (_, i) => ({ order: `ORD-${5000 + i}`, total: i }))

        expect(records(orders, 'ORD-5020')).toEqual([orders[20]])
        expect(records(orders, 'pedido ord 5020')[0]).toBe(orders[20])
    })

    it('keeps the entries that only have a very common word', () => {
        const orders = Array.from({ length: 40 }, (_, i) => ({ id: i, status: i < 30 ? 'pendiente' : i < 33 ? 'rechazada' : 'pagada' }))

        expect(records(orders, 'pendiente rechazada')).toHaveLength(33)
    })

    it('shows the matching fields of a large record', () => {
        const row = { id: 'A-1', ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`field_${i}`, `value number ${i}`])), note: 'retenido en aduana' }
        const [match] = search({ rows: [row] }, 'aduana')

        expect(match).toMatchObject({ partial: true, record: { 'rows[0].id': 'A-1', 'rows[0].note': 'retenido en aduana' } })
        expect(JSON.stringify(match.record).length).toBeLessThan(700)
    })

    it('says when part of a huge item was not searched', () => {
        const rows = (length: number) => Array.from({ length }, (_, i) => ({ a: i, b: 'x', c: 'y', d: 'z', e: 'w', name: `row${i}` }))

        expect(searchContent(rows(50_000), 'row49999')).toMatchObject({ incomplete: false, matches: [{ path: '[49999].name' }] })
        expect(searchContent(rows(200_000), 'row199999')).toEqual({ incomplete: true, matches: [] })
    })

    it('finds a line that starts with a pipe and is not a table', () => {
        expect(records('intro\n\n| clave secreta del acuerdo\n\nfin', 'secreta')).toEqual(['| clave secreta del acuerdo'])
    })

    it('cuts a huge row around its words', () => {
        const [match] = search(`sku,note,price\nA,${'x '.repeat(3000)}needle,1\nB,y,2\nC,z,3`, 'needle')

        expect(match.record).toContain('needle')
        expect(String(match.record).length).toBeLessThan(1300)
    })

    it('searches numbers and words spread over the fields of a JSON record', () => {
        const invoices = { result: { total: 2, items: [{ id: 4021, client: 'Ana', status: 'vencida' }, { id: 4022, client: 'Luis', status: 'pagada' }] } }

        expect(search(invoices, '4022')).toEqual([{ path: 'result.items[1].id', record: invoices.result.items[1] }])
        expect(search(invoices, 'ana vencida')[0].record).toBe(invoices.result.items[0])
        expect(records(JSON.stringify(invoices), 'Luis')).toEqual([invoices.result.items[1]])
    })

    it('returns CSV rows with their header', () => {
        const csv = 'sku,name,price\n' + Array.from({ length: 100 }, (_, i) => `A${i},item ${i},${i * 10}`).join('\n') + '\nB1,"Lamp, brass",45'

        expect(records(csv, 'A57')).toEqual(['sku,name,price\nA57,item 57,570'])
        expect(records(csv, 'brass price')[0]).toBe('sku,name,price\nB1,"Lamp, brass",45')
    })

    it('keeps the column names under a title row', () => {
        const rows = 'A,x,1\nB,y,2\nC,z,3'
        const sheet = '## Sales\n\n| Sales report |  |  |\n| --- | --- | --- |\n| sku | name | price |\n| A | x | 1 |'

        expect(records(`Sales report 2026\nsku,name,price\n${rows}`, 'B')).toEqual(['sku,name,price\nB,y,2'])
        expect(records(`Sales report 2026\nsku,name,price\n${rows}`, 'report')).toHaveLength(1)
        expect(records(sheet, 'x')).toEqual(['| sku | name | price |\n| A | x | 1 |'])
        expect(records(sheet, 'report')).toEqual(['| Sales report |  |  |'])
    })

    it('returns table rows with their header', () => {
        const table = '## Prices\n\n| name | price |\n| --- | --- |\n' + Array.from({ length: 200 }, (_, i) => `| item ${i} | ${i} USD |`).join('\n')

        expect(search(table, 'item 150')[0]).toMatchObject({ section: 'Prices', record: '| name | price |\n| item 150 | 150 USD |' })
    })

    it('keeps a short title with its paragraph and does not cross into the next section', () => {
        const titled = `${'intro. '.repeat(100)}\n\nArticle 9\n\nThe fee is 30 USD.`
        const sections = '## Article 9\n\nThe fee is 30 USD.\n\n## Article 10\n\nThe term is 2 years.'

        expect(records(titled, 'Article 9')[0]).toBe('Article 9\n\nThe fee is 30 USD.')
        expect(records(sections, 'fee')).toEqual(['## Article 9\n\nThe fee is 30 USD.'])
    })

    it('searches the long text inside a record as passages', () => {
        const page = { results: [{ url: 'https://spotify.com', body: `${'filler line\n'.repeat(500)}\nThe warranty lasts 18 months.` }] }

        expect(search(page, 'warranty')[0]).toMatchObject({ path: 'results[0].body', record: expect.stringContaining('18 months') })
    })

    it('handles a very large text without line breaks', () => {
        const started = Date.now()

        expect(search(`${'a'.repeat(2_000_000)} needle`, 'needle')).toHaveLength(1)
        expect(Date.now() - started).toBeLessThan(2000)
    })

    it('says the number of the paragraph inside its section, counted from 1 in each section', () => {
        const filler = 'Standard terms apply here. '.repeat(10)
        const text = `## Page 1\n\n${filler}\n\n${filler}\n\n## Page 2\n\n${filler}\n\n${filler}\n\nThe deposit is 4500 USD.\n\n${filler}`

        expect(search(text, 'deposit 4500')[0]).toMatchObject({ section: 'Page 2', paragraph: 3 })
        expect(search(text, 'deposit 4500')[0].record).toContain('The deposit is 4500 USD.')
    })

    it('starts at 1 when the passage begins with the title of its section', () => {
        const text = '## Page 1\n\nFirst page text.\n\nMore first page text.\n\n## Page 2\n\nThe deposit is 4500 USD.'

        expect(search(text, 'deposit')[0]).toMatchObject({ section: 'Page 2', paragraph: 1 })
    })

    it('gives no paragraph to the rows of a table or to structured data', () => {
        expect(search('## Prices\n\n| name | price |\n| item 150 | 150 USD |', 'item 150')[0].paragraph).toBeUndefined()
        expect(search({ notes: [{ text: 'deposit 4500' }] }, 'deposit')[0].paragraph).toBeUndefined()
    })
})
