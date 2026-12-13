import { outlineOf } from '@harness/utils/outline'

describe('outlineOf', () => {
    it('gives the columns and rows of a CSV', () => {
        expect(outlineOf('sku,name,price\nA,"Lamp, brass",1\nB,y,2\nC,z,3')).toEqual({ columns: ['sku', 'name', 'price'], rows: 3 })
    })

    it('gives the columns and rows of a sheet with a single table', () => {
        expect(outlineOf('## Sales\n\n| name | total |\n| --- | --- |\n| a | 1 |\n| b | 2 |')).toEqual({ columns: ['name', 'total'], rows: 2 })
    })

    it('finds the header under a title, among uneven rows or with spaces after the commas', () => {
        const data = 'A,x,1\nB,y,2\nC,z,3\nD,w,4'

        expect(outlineOf(`Sales report 2026\n\nsku,name,price\n${data}`)).toEqual({ columns: ['sku', 'name', 'price'], rows: 4 })
        expect(outlineOf(`Sales report,,\nsku,name,price\n${data}`)).toEqual({ columns: ['sku', 'name', 'price'], rows: 4 })
        expect(outlineOf(`sku,name,price\nA,x,1\nB,y\n${data}\n${data}`)).toEqual({ columns: ['sku', 'name', 'price'], rows: 10 })
        expect(outlineOf('sku, name, price\nA, x, 1\nB, y, 2\nC, z, 3')).toEqual({ columns: ['sku', 'name', 'price'], rows: 3 })
        expect(outlineOf('## Sales\n\n| Sales report |  |\n| --- | --- |\n| name | total |\n| a | 1 |')).toEqual({ columns: ['name', 'total'], rows: 1 })
    })

    it('does not take prose for a CSV', () => {
        expect(outlineOf('First, we checked the warehouse.\nThen, we called the supplier.\nLater, we closed the order.')).toBeUndefined()
        expect(outlineOf('In May, after the audit, we paid.\nIn June, after the call, we waited.\nIn July, after the visit, we closed.')).toBeUndefined()
    })

    it('counts the pages of a PDF instead of listing them', () => {
        expect(outlineOf('## Page 1\n\nOne.\n\n## Page 2\n\nTwo.')).toEqual({ pages: 2 })
    })

    it('gives nothing for a document with several sections or tables', () => {
        const table = '| name |\n| --- |\n| a |'

        expect(outlineOf(`## One\n\n${table}\n\n## Two\n\nText.`)).toBeUndefined()
        expect(outlineOf(`${table}\n\nText.\n\n${table}`)).toBeUndefined()
    })

    it('gives nothing for text without structure', () => {
        expect(outlineOf('Just a paragraph, with a comma.\nAnd another line.')).toBeUndefined()
    })
})
