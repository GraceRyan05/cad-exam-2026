import { SQSHandler } from "aws-lambda";


export const handler: SQSHandler = async (event) => {
  console.log("Event ", JSON.stringify(event));

  for (const record of event.Records) {
    console.log("Failed add event message: ", record.body);
  }
};
