const axios = require('axios');
const fs = require('fs');

async function run() {
  const accession = process.argv[2];
  if (!accession) {
    console.error("Usage: node simulate_scan.js <ACCESSION_NUMBER>");
    process.exit(1);
  }

  console.log("Downloading test DICOM file...");
  const url = "https://raw.githubusercontent.com/pydicom/pydicom/master/src/pydicom/data/test_files/CT_small.dcm";
  
  const response = await axios.get(url, { responseType: 'arraybuffer' });
  const dicomBuffer = Buffer.from(response.data);

  // Note: Since we can't easily parse and inject DICOM tags in vanilla Node,
  // we will upload the raw DICOM file to Orthanc first...
  console.log("Uploading raw file to Orthanc...");
  const auth = { username: "admin", password: "orthanc" };
  const uploadRes = await axios.post("http://localhost:8042/instances", dicomBuffer, { auth });
  
  const instanceId = uploadRes.data.ID;
  const parentStudyId = uploadRes.data.ParentStudy;
  
  console.log(`Uploaded! Instance ID: ${instanceId}, Study ID: ${parentStudyId}`);
  
  // ...and then use Orthanc's REST API to modify the AccessionNumber of the study!
  console.log(`Injecting Accession Number: ${accession} via Orthanc API...`);
  const modifyRes = await axios.post(`http://localhost:8042/studies/${parentStudyId}/modify`, {
    Replace: {
      AccessionNumber: accession
    },
    Force: true
  }, { auth });
  
  const newStudyId = modifyRes.data.ID;
  console.log(`✅ Success! Created modified study: ${newStudyId}`);
  
  // Clean up the original uploaded study so we don't pollute Orthanc
  await axios.delete(`http://localhost:8042/studies/${parentStudyId}`, { auth });
  
  console.log("\nNext Steps:");
  console.log("1. Watch your agent logs: docker logs -f shiffa_agent");
  console.log("2. Within ~10 seconds, Orthanc will mark the modified study as Stable, and the agent will stream it to your backend!");
}

run().catch(err => {
  console.error("❌ Failed:", err.message);
  if (err.response) console.error(err.response.data);
});
