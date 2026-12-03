import { BaseEntity, BaseEntityProps } from 'nanosaas/common'

export enum ExchangeRateSource {
    COINBASE = 'coinbase',
    EXCHANGE_RATE_API = 'exchange_rate_api',
    COINGECKO = 'coingecko',
}

export interface ExchangeRateProps extends BaseEntityProps {
    from?: string
    to?: string
    rate?: number
    source?: ExchangeRateSource
    fetchedAt?: Date
}

export class ExchangeRate extends BaseEntity {
    static fromJSON (props: ExchangeRateProps): ExchangeRate {
        return new ExchangeRate(props, props.from!, props.to!, Number(props.rate), props.source!, new Date(props.fetchedAt!))
    }

    constructor (
        props: ExchangeRateProps,
        public from: string,
        public to: string,
        public rate: number,
        public source: ExchangeRateSource,
        public fetchedAt: Date,
    ) {
        super(props)
    }

    isStale (maxAgeMs: number, now: Date = new Date()): boolean {
        return now.getTime() - this.fetchedAt.getTime() >= maxAgeMs
    }

    toJSON (): ExchangeRateProps {
        return {
            ...super.toJSON(),
            from: this.from,
            to: this.to,
            rate: this.rate,
            source: this.source,
            fetchedAt: this.fetchedAt,
        }
    }
}
