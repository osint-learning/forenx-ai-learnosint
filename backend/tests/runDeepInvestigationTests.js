const { extractEvidenceFromOutput, evaluateNormalizedStudentAnswer } = require("../services/ai/investigationAiService");

console.log("================================================================");
console.log("FORENX AI DEEP INVESTIGATION & EVIDENCE EXTRACTION TEST SUITE");
console.log("================================================================\n");

let allPassed = true;
function check(testName, condition) {
    if (condition) {
        console.log(`[PASS] ${testName}`);
    } else {
        console.error(`[FAIL] ${testName}`);
        allPassed = false;
    }
}

// ---------------------------------------------------------------
// TEST 1: WHOIS example.com (Raw text and JSON formats)
// ---------------------------------------------------------------
console.log("--- TEST 1: WHOIS Output & Answer Validation ---");
const whoisRawExample = `% IANA WHOIS server
% for more information on IANA, visit http://www.iana.org
% This query returned 1 object

domain:       EXAMPLE.COM

organisation: Internet Assigned Numbers Authority

created:      1992-01-01
source:       IANA
`;

const whoisEvidence = extractEvidenceFromOutput("whois", whoisRawExample, "example.com");
check("WHOIS extracts at least 1 evidence item", whoisEvidence.length > 0);
const createdItem = whoisEvidence.find(e => e.targetConcept === "1992-01-01");
check("WHOIS extracts creation date 1992-01-01", !!createdItem);
check("Question asks for creation date", createdItem?.question.includes("creation date"));
check("Hints follow progressive structure", createdItem?.hints.length === 3);

// Test answers from Section 18
const whoisTarget = "1992-01-01";
const ansA = evaluateNormalizedStudentAnswer("1992-01-01", whoisTarget, "created");
check("Ans A: 1992-01-01 is CORRECT", ansA.status === "CORRECT");

const ansB = evaluateNormalizedStudentAnswer('"1992-01-01"', whoisTarget, "created");
check('Ans B: "1992-01-01" is CORRECT', ansB.status === "CORRECT");

const ansC = evaluateNormalizedStudentAnswer("created: 1992-01-01", whoisTarget, "created");
check("Ans C: created: 1992-01-01 is CORRECT", ansC.status === "CORRECT");

const ansD = evaluateNormalizedStudentAnswer('"created": "1992-01-01"', whoisTarget, "created");
check('Ans D: "created": "1992-01-01" is CORRECT', ansD.status === "CORRECT");

const ansE = evaluateNormalizedStudentAnswer("all lines are showing null", whoisTarget, "created");
check("Ans E: all lines are showing null is INCORRECT", ansE.status === "INCORRECT");

const ansF = evaluateNormalizedStudentAnswer("2000-01-01", whoisTarget, "created");
check("Ans F: 2000-01-01 is INCORRECT", ansF.status === "INCORRECT");

const ansG = evaluateNormalizedStudentAnswer("registrar", whoisTarget, "created");
check("Ans G: registrar is INCORRECT", ansG.status === "INCORRECT");

const ansH = evaluateNormalizedStudentAnswer("random text", whoisTarget, "created");
check("Ans H: random text is INCORRECT", ansH.status === "INCORRECT");

const ansI = evaluateNormalizedStudentAnswer("WHOIS", whoisTarget, "created");
check("Ans I: WHOIS is INCORRECT", ansI.status === "INCORRECT");

const ansJ = evaluateNormalizedStudentAnswer("server response", whoisTarget, "created");
check("Ans J: server response is INCORRECT", ansJ.status === "INCORRECT");

// Also test JSON wrapped WHOIS
const whoisJsonExample = JSON.stringify({
    domain: "example.com",
    created: "1992-01-01",
    organisation: "Internet Assigned Numbers Authority"
}, null, 2);
const whoisJsonEvidence = extractEvidenceFromOutput("whois", whoisJsonExample, "example.com");
check("WHOIS JSON wrapped format extracts 1992-01-01", whoisJsonEvidence.some(e => e.targetConcept === "1992-01-01"));

// ---------------------------------------------------------------
// TEST 2: DIG Output & Answer Validation (Section 19)
// ---------------------------------------------------------------
console.log("\n--- TEST 2: DIG Output & Answer Validation ---");
const digRawOutput = `; <<>> DiG 9.18.1-1ubuntu1.3-Ubuntu <<>> example.com
;; global options: +cmd
;; Got answer:
;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 48943
;; flags: qr rd ra; QUERY: 1, ANSWER: 1, AUTHORITY: 0, ADDITIONAL: 1

;; QUESTION SECTION:
;example.com.			IN	A

;; ANSWER SECTION:
example.com.		86400	IN	A	93.184.216.34

;; Query time: 24 msec
;; SERVER: 8.8.8.8#53(8.8.8.8) (UDP)
;; MSG SIZE  rcvd: 56
`;

const digEvidence = extractEvidenceFromOutput("dig", digRawOutput, "example.com");
check("DIG extracts A record evidence", digEvidence.length > 0);
const digItem = digEvidence.find(e => e.targetConcept === "93.184.216.34");
check("DIG extracted value is 93.184.216.34", !!digItem);

const digAns1 = evaluateNormalizedStudentAnswer("93.184.216.34", "93.184.216.34", "A Record");
check("DIG correct IP: 93.184.216.34 is CORRECT", digAns1.status === "CORRECT");

const digAns2 = evaluateNormalizedStudentAnswer("Address: 93.184.216.34", "93.184.216.34", "A Record");
check("DIG correct IP with label: Address: 93.184.216.34 is CORRECT", digAns2.status === "CORRECT");

const digAns3 = evaluateNormalizedStudentAnswer("127.0.0.1", "93.184.216.34", "A Record");
check("DIG wrong IP: 127.0.0.1 is INCORRECT", digAns3.status === "INCORRECT");

const digAns4 = evaluateNormalizedStudentAnswer("server response", "93.184.216.34", "A Record");
check("DIG generic response: server response is INCORRECT", digAns4.status === "INCORRECT");

// ---------------------------------------------------------------
// TEST 3: NMAP Output & Answer Validation (Section 19)
// ---------------------------------------------------------------
console.log("\n--- TEST 3: NMAP Output & Answer Validation ---");
const nmapRawOutput = `Starting Nmap 7.93 ( https://nmap.org ) at 2026-09-28 12:00
Nmap scan report for example.com (93.184.216.34)
Host is up (0.015s latency).
PORT    STATE SERVICE
80/tcp  open  http
443/tcp open  https
Nmap done: 1 IP address (1 host up) scanned in 0.22 seconds
`;

const nmapEvidence = extractEvidenceFromOutput("nmap", nmapRawOutput, "example.com");
check("Nmap extracts open ports", nmapEvidence.length >= 2);
const port80 = nmapEvidence.find(e => e.targetConcept === "80/tcp open http");
check("Nmap extracted port 80/tcp open http", !!port80);

const nmapAns1 = evaluateNormalizedStudentAnswer("80/tcp open http", "80/tcp open http", "Open Port");
check("Nmap answer: 80/tcp open http is CORRECT", nmapAns1.status === "CORRECT");

const nmapAns2 = evaluateNormalizedStudentAnswer("80/tcp", "80/tcp open http", "Open Port");
check("Nmap answer: 80/tcp is CORRECT", nmapAns2.status === "CORRECT");

const nmapAns3 = evaluateNormalizedStudentAnswer("80", "80/tcp open http", "Open Port");
check("Nmap answer: 80 is CORRECT", nmapAns3.status === "CORRECT");

const nmapAns4 = evaluateNormalizedStudentAnswer("http", "80/tcp open http", "Open Port");
check("Nmap answer: http is CORRECT", nmapAns4.status === "CORRECT");

const nmapAns5 = evaluateNormalizedStudentAnswer("22", "80/tcp open http", "Open Port");
check("Nmap answer: 22 is INCORRECT", nmapAns5.status === "INCORRECT");

const nmapAns6 = evaluateNormalizedStudentAnswer("all ports closed", "80/tcp open http", "Open Port");
check("Nmap answer: all ports closed is INCORRECT", nmapAns6.status === "INCORRECT");

// ---------------------------------------------------------------
// TEST 4: EXIFTOOL Output & Answer Validation (Section 19)
// ---------------------------------------------------------------
console.log("\n--- TEST 4: EXIFTOOL Output & Answer Validation ---");
const exifRawOutput = `File Name                       : sample.jpg
File Size                       : 125 kB
File Type                       : JPEG
MIME Type                       : image/jpeg
Camera Model Name               : Canon EOS 5D Mark IV
Create Date                     : 2023:05:12 14:22:01
Software                        : Adobe Photoshop CC
`;

const exifEvidence = extractEvidenceFromOutput("exiftool", exifRawOutput, "sample.jpg");
check("ExifTool extracts metadata evidence", exifEvidence.length >= 2);
const fileTypeItem = exifEvidence.find(e => e.targetConcept === "JPEG");
check("ExifTool extracted File Type = JPEG", !!fileTypeItem);

const exifAns1 = evaluateNormalizedStudentAnswer("JPEG", "JPEG", "File Type");
check("ExifTool answer: JPEG is CORRECT", exifAns1.status === "CORRECT");

const exifAns2 = evaluateNormalizedStudentAnswer('"JPEG"', "JPEG", "File Type");
check('ExifTool answer: "JPEG" is CORRECT', exifAns2.status === "CORRECT");

const exifAns3 = evaluateNormalizedStudentAnswer("File Type: JPEG", "JPEG", "File Type");
check("ExifTool answer: File Type: JPEG is CORRECT", exifAns3.status === "CORRECT");

const exifAns4 = evaluateNormalizedStudentAnswer("PNG", "JPEG", "File Type");
check("ExifTool answer: PNG is INCORRECT", exifAns4.status === "INCORRECT");

const exifAns5 = evaluateNormalizedStudentAnswer("random metadata", "JPEG", "File Type");
check("ExifTool answer: random metadata is INCORRECT", exifAns5.status === "INCORRECT");

console.log("\n----------------------------------------------------------------");
console.log(`DEEP INVESTIGATION EVIDENCE TESTS RESULT: ${allPassed ? "ALL PASSED (100%)" : "FAILED"}`);
console.log("----------------------------------------------------------------\n");
process.exit(allPassed ? 0 : 1);
