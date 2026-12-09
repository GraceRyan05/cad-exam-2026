import * as cdk from "aws-cdk-lib";
import * as lambdanode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as events from "aws-cdk-lib/aws-lambda-event-sources";
import * as destinations from "aws-cdk-lib/aws-lambda-destinations";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import { events as seedEvents } from "../seed/events";
import { generateBatch } from "../shared/util";
import * as custom from "aws-cdk-lib/custom-resources";
import { Construct } from "constructs";

export class TicketingStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Tables

    const eventsTable = new dynamodb.Table(this, "EventsTable", {
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      partitionKey: { name: "id", type: dynamodb.AttributeType.STRING },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      tableName: "Events",
    });

    const ordersTable = new dynamodb.Table(this, "OrdersTable", {
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      partitionKey: { name: "orderId", type: dynamodb.AttributeType.NUMBER },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      tableName: "Orders",
      stream: dynamodb.StreamViewType.NEW_IMAGE,
    });


    new custom.AwsCustomResource(this, "eventsddbInitData", {
      onCreate: {
        service: "DynamoDB",
        action: "batchWriteItem",
        parameters: {
          RequestItems: {
            [eventsTable.tableName]: generateBatch(seedEvents),
          },
        },
        physicalResourceId: custom.PhysicalResourceId.of("eventsddbInitData"),
      },
      policy: custom.AwsCustomResourcePolicy.fromSdkCalls({
        resources: [eventsTable.tableArn],
      }),
    });

    // Integration infrastructure

    const ticketingTopic = new sns.Topic(this, "TicketingTopic", {
      displayName: "Ticketing topic",
    });


    const ordersQueue = new sqs.Queue(this, "OrdersQ", {
      receiveMessageWaitTime: cdk.Duration.seconds(10),
    });

    //Adding the new failed events queue to handle failed events from lambdaA
    const failedEventsQueue = new sqs.Queue(this, "FailedEventsQ", {
      receiveMessageWaitTime: cdk.Duration.seconds(10),
    })



    // Lambda functions

    const lambdaA = new lambdanode.NodejsFunction(this, "lambdaA", {
      runtime: lambda.Runtime.NODEJS_22_X,
      entry: `${__dirname}/../lambdas/lambdaA.ts`,
      timeout: cdk.Duration.seconds(15),
      memorySize: 128,
      retryAttempts: 0,
      environment: {
        TABLE_NAME: eventsTable.tableName,
        REGION: "eu-west-1",
      },
      onFailure: new destinations.SqsDestination(failedEventsQueue),
    });


    const lambdaB = new lambdanode.NodejsFunction(this, "lambdaB", {
      runtime: lambda.Runtime.NODEJS_22_X,
      entry: `${__dirname}/../lambdas/lambdaB.ts`,
      timeout: cdk.Duration.seconds(15),
      memorySize: 128,
      retryAttempts: 0,
      environment: {
        REGION: "eu-west-1",
      },
    });

    const lambdaC = new lambdanode.NodejsFunction(this, "lambdaC", {
      runtime: lambda.Runtime.NODEJS_22_X,
      entry: `${__dirname}/../lambdas/lambdaC.ts`,
      timeout: cdk.Duration.seconds(15),
      memorySize: 128,
      environment: {
        TABLE_NAME: ordersTable.tableName,   
        REGION: "eu-west-1",
      },
    });



    const lambdaD = new lambdanode.NodejsFunction(this, "lambdaD", {
      runtime: lambda.Runtime.NODEJS_22_X,
      entry: `${__dirname}/../lambdas/lambdaD.ts`,
      timeout: cdk.Duration.seconds(15),
      memorySize: 128,
      environment: {
        TABLE_NAME: eventsTable.tableName,   
        REGION: "eu-west-1",
      },
    });

    

    // Subscriptions

    ticketingTopic.addSubscription(
      new subs.LambdaSubscription(lambdaA, {
        filterPolicy: {
          event_type: sns.SubscriptionFilter.stringFilter({
            allowlist: ["Theatre", "Festival"],
          }),
        },
      })
    );

    ticketingTopic.addSubscription(
      new subs.SqsSubscription(ordersQueue, {
        filterPolicyWithMessageBody: {
          orderId: sns.FilterOrPolicy.filter(sns.SubscriptionFilter.existsFilter()),
        },
      })
    )


    //event source for lambdaB to process failed events from lambdaA
    lambdaB.addEventSource(new events.SqsEventSource(failedEventsQueue));

    //event source for lambdaC to process orders from the ordersQueue
    lambdaC.addEventSource(new events.SqsEventSource(ordersQueue, {
      batchSize: 10,
      maxBatchingWindow: cdk.Duration.seconds(5),
    }));

    //event source for lambdaD to process orders from the ordersTable
    lambdaD.addEventSource(new events.DynamoEventSource(ordersTable, {
      startingPosition: lambda.StartingPosition.LATEST,
    }));    

    // Permissions

    eventsTable.grantReadWriteData(lambdaA);

    ordersTable.grantReadWriteData(lambdaC);

    eventsTable.grantReadWriteData(lambdaD);

  
    // Output

    new cdk.CfnOutput(this, "TicketingTopicArn", {
      value: ticketingTopic.topicArn,
    });
  }
}
