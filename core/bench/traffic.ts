import type { BenchTraffic } from '@core/models'

/** Строк журнала на подключение (в окне — столько же). */
const TRAFFIC_MAX = 500

/** Журнал обмена подключения: последние строки с номерами, окна дочитывают новее своего курсора. */
export class TrafficRing {
    private lines: BenchTraffic[] = []
    private seq = 0

    push(dir: BenchTraffic['dir'], text: string): void {
        this.lines.push({ id: ++this.seq, at: Date.now(), dir, text })
        if (this.lines.length > TRAFFIC_MAX) this.lines.splice(0, this.lines.length - TRAFFIC_MAX)
    }

    since(cursor: number): BenchTraffic[] {
        const i = this.lines.findIndex((e) => e.id > cursor)
        return i < 0 ? [] : this.lines.slice(i)
    }

    clear(): void {
        this.lines = []
    }
}
