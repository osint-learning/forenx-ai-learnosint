const aiService = require("../services/ai/investigationAiService");

async function runTests() {
    console.log("================================================================");
    console.log("TESTING FULL INVESTIGATION AI SERVICE INTEGRATION");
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

    // 1. TEST WHOIS FINDING GENERATION & VALIDATION
    console.log("--- 1. Testing WHOIS Deep Output Finding & Student Answers ---");
    const whoisOutput = `% IANA WHOIS server
domain:       EXAMPLE.COM
organisation: Internet Assigned Numbers Authority
created:      1992-01-01
source:       IANA`;

    const whoisFinding = await aiService.generateDeepOutputCandidateFinding(
        "whois",
        "whois example.com",
        whoisOutput,
        "example.com"
    );

    console.log("Generated WHOIS Finding:", {
        title: whoisFinding.title,
        question: whoisFinding.question,
        targetConcept: whoisFinding.targetConcept,
        hints: whoisFinding.hints,
    });

    check("WHOIS finding targetConcept is '1992-01-01'", whoisFinding.targetConcept === "1992-01-01");
    check("WHOIS question is grounded in creation date", whoisFinding.question.toLowerCase().includes("creation date"));
    check("Hints length is 3 (progressive)", whoisFinding.hints.length === 3);

    // Test answers A through F
    const resA = await aiService.evaluateStudentAnswer(whoisFinding, "1992-01-01", 1);
    check("Ans A (1992-01-01): CORRECT", resA.status === "CORRECT");

    const resB = await aiService.evaluateStudentAnswer(whoisFinding, '"1992-01-01"', 1);
    check('Ans B ("1992-01-01"): CORRECT', resB.status === "CORRECT");

    const resC = await aiService.evaluateStudentAnswer(whoisFinding, "created: 1992-01-01", 1);
    check("Ans C (created: 1992-01-01): CORRECT", resC.status === "CORRECT");

    const resD = await aiService.evaluateStudentAnswer(whoisFinding, '"created": "1992-01-01"', 1);
    check('Ans D ("created": "1992-01-01"): CORRECT', resD.status === "CORRECT");

    const resE = await aiService.evaluateStudentAnswer(whoisFinding, "all lines are showing null", 1);
    check("Ans E (all lines are showing null): INCORRECT", resE.status === "INCORRECT");

    const resF = await aiService.evaluateStudentAnswer(whoisFinding, "2000-01-01", 1);
    check("Ans F (2000-01-01): INCORRECT", resF.status === "INCORRECT");

    const resG = await aiService.evaluateStudentAnswer(whoisFinding, "registrar", 1);
    check("Ans G (registrar): INCORRECT", resG.status === "INCORRECT");

    const resH = await aiService.evaluateStudentAnswer(whoisFinding, "random text", 1);
    check("Ans H (random text): INCORRECT", resH.status === "INCORRECT");

    const resI = await aiService.evaluateStudentAnswer(whoisFinding, "WHOIS", 1);
    check("Ans I (WHOIS): INCORRECT", resI.status === "INCORRECT");

    const resJ = await aiService.evaluateStudentAnswer(whoisFinding, "server response", 1);
    check("Ans J (server response): INCORRECT", resJ.status === "INCORRECT");

    // Progressive Hint test
    const hint1 = await aiService.evaluateStudentAnswer(whoisFinding, "wrong", 1);
    check("Attempt 1 receives hint 1", hint1.hint === whoisFinding.hints[0]);

    const hint2 = await aiService.evaluateStudentAnswer(whoisFinding, "wrong", 2);
    check("Attempt 2 receives hint 2", hint2.hint === whoisFinding.hints[1]);

    const hint3 = await aiService.evaluateStudentAnswer(whoisFinding, "wrong", 3);
    check("Attempt 3 receives hint 3", hint3.hint === whoisFinding.hints[2]);

    // 2. TEST DIG FINDING GENERATION & VALIDATION
    console.log("\n--- 2. Testing DIG Deep Output Finding & Student Answers ---");
    const digOutput = `;; QUESTION SECTION:
;example.com.			IN	A

;; ANSWER SECTION:
example.com.		86400	IN	A	93.184.216.34

;; Query time: 24 msec
;; SERVER: 8.8.8.8#53(8.8.8.8)`;

    const digFinding = await aiService.generateDeepOutputCandidateFinding(
        "dig",
        "dig example.com",
        digOutput,
        "example.com"
    );
    console.log("Generated DIG Finding:", {
        title: digFinding.title,
        question: digFinding.question,
        targetConcept: digFinding.targetConcept,
    });
    check("DIG targetConcept is 93.184.216.34", digFinding.targetConcept === "93.184.216.34");

    const digAnsCorrect = await aiService.evaluateStudentAnswer(digFinding, "93.184.216.34", 1);
    check("DIG correct answer evaluated as CORRECT", digAnsCorrect.status === "CORRECT");

    const digAnsWrong = await aiService.evaluateStudentAnswer(digFinding, "10.0.0.1", 1);
    check("DIG wrong IP evaluated as INCORRECT", digAnsWrong.status === "INCORRECT");

    // 3. TEST NMAP FINDING GENERATION & VALIDATION
    console.log("\n--- 3. Testing NMAP Deep Output Finding & Student Answers ---");
    const nmapOutput = `Starting Nmap 7.93
PORT    STATE SERVICE
80/tcp  open  http
443/tcp open  https`;

    const nmapFinding = await aiService.generateDeepOutputCandidateFinding(
        "nmap",
        "nmap -F example.com",
        nmapOutput,
        "example.com"
    );
    console.log("Generated NMAP Finding:", {
        title: nmapFinding.title,
        question: nmapFinding.question,
        targetConcept: nmapFinding.targetConcept,
    });
    check("NMAP targetConcept is 80/tcp open http", nmapFinding.targetConcept === "80/tcp open http");

    const nmapAnsCorrect = await aiService.evaluateStudentAnswer(nmapFinding, "80/tcp", 1);
    check("NMAP port '80/tcp' evaluated as CORRECT", nmapAnsCorrect.status === "CORRECT");

    const nmapAnsWrong = await aiService.evaluateStudentAnswer(nmapFinding, "22/tcp", 1);
    check("NMAP port '22/tcp' evaluated as INCORRECT", nmapAnsWrong.status === "INCORRECT");

    // 4. TEST EXIFTOOL FINDING GENERATION & VALIDATION
    console.log("\n--- 4. Testing EXIFTOOL Deep Output Finding & Student Answers ---");
    const exifOutput = `File Name                       : photo.jpg
File Type                       : JPEG
MIME Type                       : image/jpeg
Camera Model Name               : Canon EOS 5D Mark IV`;

    const exifFinding = await aiService.generateDeepOutputCandidateFinding(
        "exiftool",
        "exiftool photo.jpg",
        exifOutput,
        "photo.jpg"
    );
    console.log("Generated EXIFTOOL Finding:", {
        title: exifFinding.title,
        question: exifFinding.question,
        targetConcept: exifFinding.targetConcept,
    });
    check("EXIFTOOL targetConcept is JPEG", exifFinding.targetConcept === "JPEG");

    const exifAnsCorrect = await aiService.evaluateStudentAnswer(exifFinding, "JPEG", 1);
    check("EXIFTOOL answer 'JPEG' is CORRECT", exifAnsCorrect.status === "CORRECT");

    const exifAnsWrong = await aiService.evaluateStudentAnswer(exifFinding, "PNG", 1);
    check("EXIFTOOL answer 'PNG' is INCORRECT", exifAnsWrong.status === "INCORRECT");

    console.log("\n----------------------------------------------------------------");
    console.log(`FULL INTEGRATION TEST RESULT: ${allPassed ? "ALL PASSED (100%)" : "FAILED"}`);
    console.log("----------------------------------------------------------------\n");
    process.exit(allPassed ? 0 : 1);
}

runTests().catch(e => {
    console.error("Test error:", e);
    process.exit(1);
});
