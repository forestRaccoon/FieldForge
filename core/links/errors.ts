export type LinkErrorCode = 'open-failed' | 'not-open' | 'write-failed' | 'lost'

export class LinkError extends Error {
    readonly code: LinkErrorCode

    constructor(code: LinkErrorCode, message: string) {
        super(message)
        this.name = 'LinkError'
        this.code = code
    }
}