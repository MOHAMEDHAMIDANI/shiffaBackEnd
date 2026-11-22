/**
 * Simulates a scanner: sends a sample CT image into the local Orthanc with
 * the given accession number. The agent then uploads it to Shiffa, which
 * links it to the order with that accession.
 *
 *   node simulate_scan.js <ACCESSION_NUMBER>
 *
 * Run it on the gateway PC (Orthanc REST is only reachable from localhost).
 * Reads ORTHANC_PASS from .env.
 */
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const axios = require('axios');

const ORTHANC = process.env.ORTHANC_LOCAL_URL || 'http://localhost:8042';
const auth = { username: 'shiffa', password: process.env.ORTHANC_PASS || '' };

async function run() {
  const accession = process.argv[2];
  if (!accession) {
    console.error('Usage: node simulate_scan.js <ACCESSION_NUMBER>');
    process.exit(1);
  }

  console.log('Downloading a sample DICOM file...');
  const url = 'https://raw.githubusercontent.com/pydicom/pydicom/main/src/pydicom/data/test_files/CT_small.dcm';
  const { data } = await axios.get(url, { responseType: 'arraybuffer' });

  console.log('Sending it to Orthanc...');
  const upload = await axios.post(`${ORTHANC}/instances`, Buffer.from(data), { auth });
  const studyId = upload.data.ParentStudy;

  // Give the study the order's accession number, as a scanner using the
  // worklist would, then drop the original.
  console.log(`Setting AccessionNumber=${accession}...`);
  const modified = await axios.post(
    `${ORTHANC}/studies/${studyId}/modify`,
    { Replace: { AccessionNumber: accession }, Force: true },
    { auth },
  );
  await axios.delete(`${ORTHANC}/studies/${studyId}`, { auth });

  console.log(`Done. Study ${modified.data.ID} created.`);
  console.log('After about 30 seconds Orthanc marks it stable and the agent uploads it.');
  console.log('Follow it with: docker logs -f shiffa_agent');
}

run().catch((err) => {
  console.error('Failed:', err.message);
  if (err.response) console.error(err.response.data);
  process.exit(1);
});
