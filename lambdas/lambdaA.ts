/* eslint-disable import/extensions, import/no-absolute-path */
import { SNSHandler } from "aws-lambda";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { DBEventItem, Event } from "../shared/types";
import { createDDbDocClient } from "../shared/db";

const ddbDocClient = createDDbDocClient();

export const handler: SNSHandler = async (event) => {
  console.log("Event ", JSON.stringify(event));

  for (const record of event.Records) {
    const sns = record.Sns;
    const message: Event = JSON.parse(sns.Message);
    const typeOfVenue = sns.MessageAttributes.venue_type?.Value;
    const typeOfEvent = sns.MessageAttributes.event_type?.Value;

    //throw an exception for a Sport Event being held in a Theatre Venue
    if(typeOfEvent === "Sport" && typeOfVenue === "Theatre") {
        throw new Error('Error: A Sport Event cannot be held in a Theatre Venue (${message.id}).');
    }

    const item: DBEventItem = {
      ...message,
      venueType: typeOfVenue as DBEventItem["venueType"],
      eventType: typeOfEvent as DBEventItem["eventType"],


    };

    

    await ddbDocClient.send(
      new PutCommand({ TableName: process.env.TABLE_NAME, Item: item })
    );
  }
};
