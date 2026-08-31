import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class DicomInstallerService {
  /**
   * Reads install.ps1 from the agent directory and injects the live apiBase.
   * Using a real .ps1 file avoids all TypeScript template-literal escaping
   * conflicts with PowerShell's own backtick and $ syntax.
   */
  generateWindowsInstaller(apiBase: string): string {
    const candidates = [
      path.join(process.cwd(), '..', 'shiffa-dicom-agent', 'install.ps1'),
      path.join(process.cwd(), 'shiffa-dicom-agent', 'install.ps1'),
      path.join('/opt/shiffa-agent', 'install.ps1'),
    ];

    const scriptPath = candidates.find((p) => fs.existsSync(p));

    if (!scriptPath) {
      throw new Error(
        'install.ps1 not found. Ensure shiffa-dicom-agent/ is sibling to the backend.',
      );
    }

    const template = fs.readFileSync(scriptPath, 'utf8');
    return template.replace(/\{\{API_BASE\}\}/g, apiBase);
  }
}
