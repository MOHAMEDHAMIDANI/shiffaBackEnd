import { Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Serves the gateway installers with the live API base injected.
 * Real script files are used (not TS template strings) so PowerShell/bash
 * syntax ($, backticks) needs no escaping.
 */
@Injectable()
export class DicomInstallerService {
  private read(file: string): string {
    const candidates = [
      path.join(process.cwd(), 'shiffa-dicom-agent', file),
      path.join(process.cwd(), '..', 'shiffa-dicom-agent', file),
      path.join('/opt/shiffa-agent', file),
      path.join(process.cwd(), 'agent-assets', file),
    ];
    const p = candidates.find((c) => fs.existsSync(c));
    if (!p) throw new NotFoundException(`${file} is not available on this server`);
    return fs.readFileSync(p, 'utf8');
  }

  generateWindowsInstaller(apiBase: string): string {
    return this.read('install.ps1').replace(/\{\{API_BASE\}\}/g, apiBase);
  }

  generateLinuxInstaller(apiBase: string): string {
    return this.read('install.sh').replace(/\{\{API_BASE\}\}/g, apiBase);
  }
}
