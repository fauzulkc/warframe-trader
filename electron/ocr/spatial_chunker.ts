export interface BoundingBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type ScreenLayoutType = 'FOUNDRY' | 'INVENTORY_GRID' | 'RELIC_REWARD' | 'MOD_INSPECT' | 'GENERIC_GRID';

export interface CardChunk {
  id: string;
  row: number;
  col: number;
  layoutType: ScreenLayoutType;
  cardBox: BoundingBox;
  titleBox: BoundingBox;
  badgeBox?: BoundingBox;
  iconBox?: BoundingBox;
}

export interface ScreenDimensions {
  width: number;
  height: number;
}

export class SpatialCardChunker {
  /**
   * Classify screen layout based on header text, full OCR text, or dimensions
   */
  public classifyLayout(headerText: string, dims: ScreenDimensions, fullText?: string): ScreenLayoutType {
    const combined = `${headerText} ${fullText || ''}`.toUpperCase();

    // 1. Check for Foundry indicators (including common OCR misspellings like INDRY / OUNDRY)
    if (
      combined.includes('FOUNDRY') ||
      combined.includes('INDRY') ||
      combined.includes('OUNDRY') ||
      combined.includes('FOUNDR') ||
      combined.includes('BLUEPRINT') ||
      combined.includes('BLUEPRINTS') ||
      combined.includes('COMPONENTS') ||
      combined.includes('REPLICATE') ||
      combined.includes('RUSH')
    ) {
      return 'FOUNDRY';
    }

    if (combined.includes('INVENTORY') || combined.includes('WEAPONS') || combined.includes('WARFRAMES') || combined.includes('SELL')) {
      return 'INVENTORY_GRID';
    }
    if (combined.includes('SELECT AN ITEM') || combined.includes('REWARD') || combined.includes('RELIC')) {
      return 'RELIC_REWARD';
    }
    if (combined.includes('DRAIN') || combined.includes('POLARITY') || combined.includes('RIVEN')) {
      return 'MOD_INSPECT';
    }

    // Heuristic by aspect ratio and height:
    const ratio = dims.width / dims.height;

    // 1. Signature 2:1 crop ratio (Foundry 2x3 grid crop e.g. 780x390, ratio ~1.75 - 2.25)
    if (ratio >= 1.75 && ratio <= 2.25 && dims.height >= 350 && dims.height <= 550) {
      return 'FOUNDRY';
    }

    // 2. Windowed / 16:9 Foundry screens with partial or corrupted OCR indicators (like INDRY, OUNDRY, BLUEPRINT)
    if (ratio >= 1.50 && ratio <= 2.40 && dims.height >= 320 && dims.height <= 600) {
      if (/found|indry|oundry|blue|compon|build/i.test(combined)) {
        return 'FOUNDRY';
      }
    }

    return 'INVENTORY_GRID';
  }

  /**
   * Generate spatial card chunks for Foundry (2 columns x 3 rows)
   */
  public generateFoundryChunks(dims: ScreenDimensions, hasWindowTitle: boolean = false): CardChunk[] {
    const { width, height } = dims;
    const chunks: CardChunk[] = [];

    // Columns: Left [3% - 49%], Right [51% - 97%]
    const colStarts = [0.03, 0.505];
    const colWidth = 0.465;

    // Rows:
    // With title bar (height ~490+): y in [0.24, 0.43], [0.44, 0.63], [0.64, 0.83]
    // Without title bar (height ~390): y in [0.15, 0.37], [0.38, 0.60], [0.61, 0.84]
    const rowStarts = hasWindowTitle ? [0.24, 0.44, 0.64] : [0.15, 0.38, 0.61];
    const rowHeight = hasWindowTitle ? 0.20 : 0.22;

    for (let r = 0; r < rowStarts.length; r++) {
      for (let c = 0; c < colStarts.length; c++) {
        const left = Math.round(colStarts[c] * width);
        const top = Math.round(rowStarts[r] * height);
        const w = Math.round(colWidth * width);
        const h = Math.round(rowHeight * height);

        // Sub-region for Title text: title is on top-right of the card
        const titleLeft = left + Math.round(0.24 * w);
        const titleTop = top + Math.round(0.16 * h);
        const titleWidth = Math.round(0.74 * w);
        const titleHeight = Math.round(0.46 * h);

        // Sub-region for status / quantity: e.g. "1 BLUEPRINT LEFT"
        const badgeLeft = left + Math.round(0.20 * w);
        const badgeTop = top + Math.round(0.72 * h);
        const badgeWidth = Math.round(0.55 * w);
        const badgeHeight = Math.round(0.25 * h);

        // Sub-region for Icon
        const iconLeft = left + Math.round(0.03 * w);
        const iconTop = top + Math.round(0.08 * h);
        const iconWidth = Math.round(0.22 * w);
        const iconHeight = Math.round(0.80 * h);

        chunks.push({
          id: `foundry_${r}_${c}`,
          row: r,
          col: c,
          layoutType: 'FOUNDRY',
          cardBox: { left, top, width: w, height: h },
          titleBox: { left: titleLeft, top: titleTop, width: titleWidth, height: titleHeight },
          badgeBox: { left: badgeLeft, top: badgeTop, width: badgeWidth, height: badgeHeight },
          iconBox: { left: iconLeft, top: iconTop, width: iconWidth, height: iconHeight }
        });
      }
    }

    return chunks;
  }

  /**
   * Generate spatial card chunks for Inventory (6 columns x 3-4 rows)
   */
  public generateInventoryChunks(dims: ScreenDimensions, rows: number = 4, hasWindowTitle: boolean = false): CardChunk[] {
    const { width, height } = dims;
    const chunks: CardChunk[] = [];

    // 6 columns from ~3.5% to ~69% (leaving right 30% for preview/inspect)
    const colStarts = [0.035, 0.145, 0.255, 0.365, 0.475, 0.585];
    const colWidth = 0.108;

    // In full windowed (height >= 400), top tabs occupy ~18%.
    // In tight crops (height < 400), first row starts at ~10%.
    const rowStarts = dims.height >= 400 ? [0.18, 0.38, 0.58, 0.78] : [0.10, 0.30, 0.50, 0.70];
    const rowHeight = 0.20;

    const activeRows = Math.min(rows, rowStarts.length);

    for (let r = 0; r < activeRows; r++) {
      for (let c = 0; c < colStarts.length; c++) {
        const left = Math.round(colStarts[c] * width);
        const top = Math.round(rowStarts[r] * height);
        const w = Math.round(colWidth * width);
        const h = Math.round(rowHeight * height);

        // In Inventory cards:
        // Item Name & Rank are in the lower strip of the card (e.g. "Serro [30]")
        const titleLeft = left;
        const titleTop = top + Math.round(0.48 * h);
        const titleWidth = w;
        const titleHeight = Math.round(0.48 * h);

        // Quantity badge: top-left corner (e.g. "✓ 2")
        const badgeLeft = left;
        const badgeTop = top;
        const badgeWidth = Math.round(0.40 * w);
        const badgeHeight = Math.round(0.30 * h);

        // Icon: top-center 66%
        const iconLeft = left + Math.round(0.10 * w);
        const iconTop = top + Math.round(0.05 * h);
        const iconWidth = Math.round(0.80 * w);
        const iconHeight = Math.round(0.50 * h);

        chunks.push({
          id: `inv_${r}_${c}`,
          row: r,
          col: c,
          layoutType: 'INVENTORY_GRID',
          cardBox: { left, top, width: w, height: h },
          titleBox: { left: titleLeft, top: titleTop, width: titleWidth, height: titleHeight },
          badgeBox: { left: badgeLeft, top: badgeTop, width: badgeWidth, height: badgeHeight },
          iconBox: { left: iconLeft, top: iconTop, width: iconWidth, height: iconHeight }
        });
      }
    }

    return chunks;
  }

  /**
   * Extract detail inspect pane chunk (right side preview in inventory screens)
   */
  public generateInspectPaneChunk(dims: ScreenDimensions): CardChunk {
    const { width, height } = dims;
    const left = Math.round(0.70 * width);
    const top = Math.round(0.50 * height);
    const w = Math.round(0.28 * width);
    const h = Math.round(0.38 * height);

    return {
      id: 'inspect_pane',
      row: -1,
      col: -1,
      layoutType: 'INVENTORY_GRID',
      cardBox: { left, top, width: w, height: h },
      titleBox: { left, top: top + Math.round(0.02 * h), width: w, height: Math.round(0.20 * h) },
      badgeBox: { left, top: top + Math.round(0.22 * h), width: w, height: Math.round(0.35 * h) }
    };
  }
}

export const spatialChunker = new SpatialCardChunker();
