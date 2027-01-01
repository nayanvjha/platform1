import { Injectable } from '@nestjs/common';
import {
  CostChangeDone,
  CostSheetRead,
  CostSwapDone,
  CostTryDone,
  ProposalWork,
  RateFileCsv,
  RateFileRead,
  RoomCheckDone,
  type CostAsk,
  type IntelligenceRateBook,
  type RateFileAsk,
} from '@tatva/contracts';
import { RoomEngineService } from '../room-engine/room-engine.service';

type Asked<K extends CostAsk['do']> = Omit<Extract<CostAsk, { do: K }>, 'do'>;

/** What a firm's pages ask the private engine. How a price is worked out is not known here. */
@Injectable()
export class FirmEngineService {
  constructor(private readonly engine: RoomEngineService) {}

  /** A firm's prices. Whoever asks has checked the person and the switches. */
  readonly costs = {
    sheet: (b: Asked<'sheet'>) => this.engine.send('costs', { do: 'sheet', ...b }, CostSheetRead),
    try: (b: Asked<'try'>) => this.engine.send('costs', { do: 'try', ...b }, CostTryDone),
    change: (b: Asked<'change'>) =>
      this.engine.send('costs', { do: 'change', ...b }, CostChangeDone),
    swap: (b: Asked<'swap'>) => this.engine.send('costs', { do: 'swap', ...b }, CostSwapDone),
    proposal: (b: Asked<'proposal'>) =>
      this.engine.send('costs', { do: 'proposal', ...b }, ProposalWork),
  };

  /** A firm's rate file, taken apart into cells, read row by row. */
  rateFile(b: Omit<Extract<RateFileAsk, { do: 'check' }>, 'do'>): Promise<RateFileRead> {
    return this.engine.send('rates', { do: 'check', ...b }, RateFileRead);
  }

  async rateCsv(rows: Extract<RateFileAsk, { do: 'csv' }>['rows']): Promise<string> {
    return (await this.engine.send('rates', { do: 'csv', rows }, RateFileCsv)).csv;
  }

  /** Whether a firm's short rate book can price a room. */
  async bookUsable(book: IntelligenceRateBook): Promise<boolean> {
    return (
      (await this.engine.send('check', { versions: [], book }, RoomCheckDone)).book_usable === true
    );
  }
}
