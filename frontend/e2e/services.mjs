/* Stands in for Ollama, the speech service and the web search, so browser tests are fast and repeatable. */
import { createServer } from "node:http";

const TRANSCRIPT = "I built an order service in Python and measured it.";
const QUESTIONS = [
  "What drew you to backend work?",
  "Which part of the order service did you design yourself?",
  "How did you test the payment retries?",
  "How does a database index speed up a query?",
  "When would adding an index slow things down?",
  "How would duplicate numbers change your approach?",
];
const COMPANY_PAGE = `# Northwind interview questions
Northwind has an online test, a technical interview and an HR round.
## 1. Given an array of integers, find two numbers that add up to a target.
Use a hash table.
## 2. How would you deal with overfitting?
## 3. Why do you want to join Northwind?
## 4. Given a sorted array, write a function to find one number.
## 5. What is the difference between a stack and a queue?
## 6. What is a deadlock?
## 7. What is the difference between SQL and NoSQL databases?
## 8. Tell me about a time you made a mistake.
## 9. Tell me about yourself.
## 10. Design a URL shortener system.
## 11. How do you detect a cycle in a linked list?`;
const webPage = (url) => ({
  title: "Northwind interview questions",
  url,
  content: "",
  raw_content: COMPANY_PAGE,
  published_date: "Tue, 11 Mar 2025 17:00:00 GMT",
});
let asked = 0;

function reply({ properties }) {
  if (properties.question)
    return { question: QUESTIONS[asked++ % QUESTIONS.length] };
  return Object.fromEntries(
    Object.entries(properties).map(([key, { enum: values }]) => [
      key,
      // The third check is always missed, so results show both outcomes.
      key === "check_3" ? false : values.includes("yes") ? "yes" : true,
    ]),
  );
}

createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const send = (body) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.url === "/api/chat") {
    const { format } = JSON.parse(Buffer.concat(chunks).toString());
    send({ message: { content: JSON.stringify(reply(format)) } });
  } else if (request.url === "/v1/audio/transcriptions")
    send({ text: TRANSCRIPT });
  else if (request.url === "/v1/chat/completions") {
    const { response_format } = JSON.parse(Buffer.concat(chunks).toString());
    const { properties } = response_format.json_schema.schema;
    const written = Object.fromEntries(
      Object.entries(properties).map(([key, { type }]) => [
        key,
        type === "array" ? ["First step", "Second step"] : `Written ${key}`,
      ]),
    );
    send({ choices: [{ message: { content: JSON.stringify(written) } }] });
  } else if (request.url === "/search")
    send({
      results: [
        ...[1, 2, 3, 4, 5].map((n) =>
          webPage(`https://prep.example/northwind-${n}`),
        ),
        webPage("https://www.glassdoor.com/northwind"),
      ],
    });
  else send({ status: "ok" });
}).listen(8012, "127.0.0.1");
