import { outlineOf } from '@harness/utils/outline'

describe('outlineOf', () => {
    it('gives the columns and rows of a CSV', () => {
        expect(outlineOf('sku,name,price\nA,"Lamp, brass",1\nB,y,2\nC,z,3')).toEqual({ columns: ['sku', 'name', 'price'], rows: 3 })
    })

    it('gives the columns and rows of a sheet with a single table', () => {
        expect(outlineOf('## Sales\n\n| name | total |\n| --- | --- |\n| a | 1 |\n| b | 2 |')).toEqual({ columns: ['name', 'total'], rows: 2 })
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
