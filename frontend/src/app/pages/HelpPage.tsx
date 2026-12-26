import { Card, PageHead } from "./parts";

const ANSWERS = [
  [
    "Where do my scores come from?",
    "For each question, a small language model looks for the points a good answer needs. The score is how many it found. It can be wrong, so read the checklist and not only the number.",
  ],
  [
    "Why are HR and custom interviews not scored?",
    "In our tests the local model could not tell strong and vague answers to these questions apart. You get a tip to check each answer yourself instead.",
  ],
  [
    "What does “Not tested yet” mean?",
    "You have not answered an interview question about that skill. It does not mean you are weak at it.",
  ],
  [
    "How is my roadmap ordered?",
    "First by how much your target role needs the skill, then by what your last interviews showed. A new result can change the order.",
  ],
  [
    "Who can see my resume and answers?",
    "They are stored on this CareerPilot server and are used for your account only. The language and speech models run on the server too. Sound recordings are not kept.",
  ],
  [
    "The microphone does not work. What can I do?",
    "Allow the microphone in your browser, or choose “Type my answers instead” before you start.",
  ],
] as const;

export function HelpPage() {
  return (
    <>
      <PageHead title="Help" intro="How CareerPilot works, in short answers." />
      {ANSWERS.map(([question, answer]) => (
        <Card key={question} title={question}>
          <p>{answer}</p>
        </Card>
      ))}
    </>
  );
}
